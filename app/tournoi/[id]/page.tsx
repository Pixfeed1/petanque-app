'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { useAuth } from '@/app/providers/AuthProvider'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmModal'

import {
  useTournamentData, useTeamManagement, useMatchActions,
  useRotation, useRankings
} from '@/hooks/tournament'

import {
  MatchCard, StandingsTable, PlayerRankingsTable,
  StartTournamentModal, RenameTeamModal, TeamFormationModal
} from '@/components/tournament'
import AdvancedStats from '@/components/tournament/AdvancedStats'

import { Button, BouleSvg, FadeIn } from '@/components/ui'

import {
  Trophy, Users, Play, Flag, Loader, Shuffle,
  Chart, Refresh, Grid
} from '@/components/Icons'

import { useEffectiveRole, type ViewRole } from '@/hooks/useEffectiveRole'
import TournamentSubNav from '@/components/tournament/TournamentSubNav'
import { thirdPlaceTeamId } from '@/lib/services/doubleEliminationIntegration'
type ActiveSection = 'apercu' | 'matchs' | 'classement' | 'equipes' | 'stats'

// Nombre minimum d'équipes pour démarrer un tournoi. Abaissé de 4 à 3 : de
// nombreux petits tournois (3 doublettes = 6 joueurs, 3 en tête-à-tête…)
// restaient bloqués en préparation, impossibles à démarrer.
const MIN_TEAMS_TO_START = 3

export default function TournamentDetailPage() {
  const router = useRouter()
  const params = useParams()
  const { organization } = useAuth()
  const { showSuccess, showError, showWarning } = useToast()
  const { confirm, ConfirmModal } = useConfirm()

  const [activeSection, setActiveSection] = useState<ActiveSection>('apercu')
  const [selectedPoule, setSelectedPoule] = useState<string>('A')
  const [currentPhase, setCurrentPhase] = useState<'poules' | 'elimination' | 'finale'>('poules')
  const [showStartModal, setShowStartModal] = useState(false)
  const [previewRole, setPreviewRole] = useState<ViewRole | null>(null)
  const [showRoleMenu, setShowRoleMenu] = useState(false)
  const [showActionsMenu, setShowActionsMenu] = useState(false)
  const [dismissedInsights, setDismissedInsights] = useState<Set<string>>(new Set())
  const [matchsFilter, setMatchsFilter] = useState<'all' | 'a_venir' | 'en_cours' | 'termine'>('all')

  const {
    tournament, setTournament, teams, matches,
    loading, isOrganizer, userPlan, realtimeConnected, loadTournamentData
  } = useTournamentData({ tournamentId: params?.id })

  // Detection automatique du role (organisateur / joueur / spectateur)
  // En mode 'joueur', identifie l'equipe du user via son email
  const {
    effectiveRole,
    baseRole,
    myEquipeId,
    isPreviewMode,
    canManage
  } = useEffectiveRole({
    tournamentId: tournament?.id,
    orgId: tournament?.org_id,
    teams,
    isOrganizer,
    previewRole,
    selectedPlayerIds: (tournament?.settings?.players as string[] | undefined) ?? null
  })

  // Alias pour compat avec le code existant
  const viewRole = effectiveRole

  const {
    availablePlayers, selectedPlayerIds, newTeamNameForCreation,
    setNewTeamNameForCreation, creatingTeam, editingTeam,
    setEditingTeam, newTeamName, setNewTeamName, showTeamFormation,
    setShowTeamFormation, togglePlayerSelection, createTeamWithPlayers,
    autoFillRemainingTeams, suggestedTeamName,
    renameTeam, getPlayersPerTeam, getTeamPlayers, resetTeamFormation
  } = useTeamManagement({
    tournament, teams, loadTournamentData,
    onSuccess: showSuccess, onError: showError, onWarning: showWarning
  })

  const handleConfirmTerrainConflict = useCallback(async (
    message: string,
    opts?: { title?: string; confirmText?: string }
  ) => {
    return await confirm({
      title: opts?.title || 'Conflit de terrain', message,
      confirmText: opts?.confirmText || 'Assigner quand même', variant: 'warning'
    })
  }, [confirm])

  const {
    isValidPoolConfiguration, getValidPoolSizes, getPoolDistribution,
    generatePoules, generatePartie, generateEliminationPhases, generateFinales,
    generateNextEliminationRound, assignTerrain
  } = useMatchActions({
    tournament, teams, matches, loadTournamentData, getTeamPlayers,
    onSuccess: showSuccess, onError: showError, onWarning: showWarning,
    onConfirmTerrainConflict: handleConfirmTerrainConflict
  })

  const { currentRotation, isRotationAvailable, reformTeamsForRotation } = useRotation({
    tournament, teams, matches, loadTournamentData,
    onSuccess: showSuccess, onError: showError, onWarning: showWarning
  })

  const {
    teamsWithStats, teamsByPoule, individualRankings,
    refreshingClassement, loadIndividualRankings, refreshClassement
  } = useRankings({ tournament, teams, matches })

  useEffect(() => {
    // Classement individuel : mêlée tournante, ou mode personnalisé « recomposé »
    // (équipes différentes à chaque manche → on classe les joueurs, pas les équipes).
    const engineRemixed = tournament?.mode === 'personnalise' &&
      (tournament?.settings?.ruleEngine as { formation?: { method?: string } } | undefined)?.formation?.method === 'remixed'
    if (tournament?.mode === 'melee_tournante' || engineRemixed) loadIndividualRankings()
  }, [tournament?.mode, tournament?.settings, loadIndividualRankings])

  useEffect(() => {
    if (!matches || matches.length === 0) { setCurrentPhase('poules'); return }
    const hasFinale = matches.some(m => m.type === 'finale' || m.type === 'petite_finale')
    const hasElim = matches.some(m => m.type === 'huitieme' || m.type === 'quart' || m.type === 'demi' || m.type === 'bye' || String(m.type || '').startsWith('de:'))
    if (hasFinale) setCurrentPhase('finale')
    else if (hasElim) setCurrentPhase('elimination')
    else setCurrentPhase('poules')
  }, [matches])

  const leadersByPoule = useMemo(() => {
    if (!teamsByPoule) return []
    return Object.keys(teamsByPoule).sort().map(poule => {
      const sorted = [...teamsByPoule[poule]].sort((a, b) => {
        const pA = (a.victories || 0) * 3 + (a.draws || 0)
        const pB = (b.victories || 0) * 3 + (b.draws || 0)
        if (pB !== pA) return pB - pA
        // Égalité de points : confrontation directe (FIPJP), comme le classement officiel.
        const direct = matches.find((m: any) => m.type === 'poule' && m.status === 'termine'
          && ((m.equipe_a_id === (a as any).id && m.equipe_b_id === (b as any).id)
           || (m.equipe_a_id === (b as any).id && m.equipe_b_id === (a as any).id)))
        if (direct && direct.score_a !== null && direct.score_b !== null && direct.score_a !== direct.score_b) {
          const winnerId = direct.score_a! > direct.score_b! ? direct.equipe_a_id : direct.equipe_b_id
          if (winnerId === (a as any).id) return -1
          if (winnerId === (b as any).id) return 1
        }
        const dA = (a.pointsFor || 0) - (a.pointsAgainst || 0)
        const dB = (b.pointsFor || 0) - (b.pointsAgainst || 0)
        return dB - dA
      })
      return { poule, leader: sorted[0] }
    }).filter(x => x.leader)
  }, [teamsByPoule, matches])

  // Podium de l'Aperçu (tournoi terminé) : basé sur les RÉSULTATS des phases
  // finales, pas sur l'ordre de création des équipes. Champion = vainqueur de
  // la finale (ou grande finale en double élim), 2e = finaliste, 3e = vainqueur
  // de la petite finale. Sans phase finale : repli sur le classement de poule.
  const finalPodium = useMemo(() => {
    if (tournament?.status !== 'termine') return []
    const byId = new Map(teamsWithStats.map(t => [(t as { id: string }).id, t]))
    const findDone = (types: string[]) => matches.find(m =>
      types.includes(m.type as string) && m.status === 'termine' && m.equipe_a_id && m.equipe_b_id)
    const gf2 = findDone(['de:GF2'])
    const finale = gf2 || findDone(['de:GF']) || findDone(['finale'])
    if (finale) {
      const winId = (finale as { winner_id?: string }).winner_id
        || ((finale.score_a ?? 0) > (finale.score_b ?? 0) ? finale.equipe_a_id : finale.equipe_b_id)
      const loseId = winId === finale.equipe_a_id ? finale.equipe_b_id : finale.equipe_a_id
      const podium = [byId.get(winId as string), byId.get(loseId as string)]
      const pf = findDone(['petite_finale'])
      if (pf) {
        const pfWin = (pf as { winner_id?: string }).winner_id
          || ((pf.score_a ?? 0) > (pf.score_b ?? 0) ? pf.equipe_a_id : pf.equipe_b_id)
        podium.push(byId.get(pfWin as string))
      } else {
        // Double élimination : 3e = perdant de la finale des repêchages.
        const deMatches = matches.filter(m => typeof m.type === 'string' && (m.type as string).startsWith('de:'))
        if (deMatches.length > 0) {
          const thirdId = thirdPlaceTeamId(deMatches.map(m => ({
            type: m.type as string,
            equipe_a_id: m.equipe_a_id ?? null,
            equipe_b_id: m.equipe_b_id ?? null,
            status: m.status,
            winner_id: (m as { winner_id?: string | null }).winner_id ?? null
          })))
          if (thirdId) podium.push(byId.get(thirdId))
        }
      }
      return podium.filter((t): t is NonNullable<typeof t> => !!t)
    }
    // Repli : premiers de chaque poule (classement FIPJP), rang par rang
    const poules = Object.keys(teamsByPoule || {}).sort().map(p => teamsByPoule[p])
    const flat: typeof teamsWithStats = []
    for (let r = 0; r < 4 && flat.length < 3; r++) {
      for (const arr of poules) if (arr[r]) flat.push(arr[r])
    }
    return flat.slice(0, 3)
  }, [tournament?.status, teamsWithStats, teamsByPoule, matches])

  const liveMatches = useMemo(() =>
    matches.filter(m => m.status === 'en_cours').slice(0, 6),
  [matches])

  const recentActivity = useMemo(() => {
    return [...matches]
      // Les « bye » du tableau (qualifiés directs) ne sont pas des matchs joués.
      .filter(m => m.status === 'termine' && m.score_a !== null && m.score_b !== null && m.type !== 'bye')
      // Tri par dernière mise à jour : les matchs du tableau ont tous tour = 1,
      // un tri par tour ferait passer la finale derrière les matchs de poule.
      .sort((a: any, b: any) => {
        const ta = Date.parse(a.updated_at || '') || 0
        const tb = Date.parse(b.updated_at || '') || 0
        if (tb !== ta) return tb - ta
        return (b.tour || 0) - (a.tour || 0)
      })
      .slice(0, 4)
  }, [matches])

  const phasesSteps = useMemo(() => {
    // Double élimination : la frise standard (8e→finale) ne correspond pas —
    // on affiche les vraies étapes : Poules → Tableau → Repêchages → Grande finale.
    const deMatches = matches.filter(m => typeof m.type === 'string' && (m.type as string).startsWith('de:')) as unknown as { type: string; status: string }[]
    if (deMatches.length > 0) {
      const pouleMatchesDE = matches.filter(m => m.type === 'poule')
      const poulesDoneDE = pouleMatchesDE.length > 0 && pouleMatchesDE.every(m => m.status === 'termine')
      const wMatches = deMatches.filter(m => (m.type as string).startsWith('de:W'))
      const lMatches = deMatches.filter(m => (m.type as string).startsWith('de:L'))
      const gf = deMatches.find(m => m.type === 'de:GF')
      const gf2 = deMatches.find(m => m.type === 'de:GF2')
      const wDone = wMatches.length > 0 && wMatches.every(m => m.status === 'termine')
      const lDone = lMatches.length > 0 && lMatches.every(m => m.status === 'termine')
      // GF2 en_attente = revanche jamais activée (le favori a gagné la GF du premier coup)
      const gfDone = !!gf && gf.status === 'termine' && (!gf2 || gf2.status === 'en_attente' || gf2.status === 'termine')
      const steps = []
      if (pouleMatchesDE.length > 0) steps.push({ id: 'poules', label: 'Poules', done: poulesDoneDE, current: !poulesDoneDE })
      if (wMatches.length > 0) steps.push({ id: 'de-tableau', label: 'Tableau', done: wDone, current: (poulesDoneDE || pouleMatchesDE.length === 0) && !wDone })
      if (lMatches.length > 0) steps.push({ id: 'de-repechages', label: 'Repêchages', done: lDone, current: lMatches.some(m => m.status !== 'en_attente') && !lDone })
      if (gf) steps.push({ id: 'de-gf', label: gf2 && gf2.status !== 'en_attente' ? 'Grandes finales' : 'Grande finale', done: gfDone, current: !gfDone && wDone })
      return steps
    }

    const has8 = matches.some(m => m.type === 'huitieme')
    const hasQ = matches.some(m => m.type === 'quart')
    const hasD = matches.some(m => m.type === 'demi')
    const hasF = matches.some(m => m.type === 'finale')
    const poulesDone = matches.filter(m => m.type === 'poule').length > 0 && matches.filter(m => m.type === 'poule').every(m => m.status === 'termine')
    const _8Done = has8 && matches.filter(m => m.type === 'huitieme').every(m => m.status === 'termine')
    const qDone = hasQ && matches.filter(m => m.type === 'quart').every(m => m.status === 'termine')
    const dDone = hasD && matches.filter(m => m.type === 'demi').every(m => m.status === 'termine')
    const fDone = hasF && matches.filter(m => m.type === 'finale').every(m => m.status === 'termine')

    // Determiner le nombre de qualifies pour ne montrer que les tours qui existeront vraiment
    const pouleMatchesForSteps = matches.filter(m => m.type === 'poule')
    const poulesSet = new Set(pouleMatchesForSteps.map(m => m.poule).filter(Boolean))
    const pouleSizeCfg = (tournament?.settings as any)?.pouleSize || 6
    const nbPoules = poulesSet.size > 0 ? poulesSet.size : Math.max(1, Math.ceil(teams.length / pouleSizeCfg))
    const qpp = (tournament?.settings as any)?.qualifiedPerPoule || 2
    // Élimination directe : toutes les équipes entrent dans le tableau, sans poules.
    const directElim = !!tournament?.settings?.eliminationDirecte
    const nbQualifies = directElim ? Math.max(2, teams.length) : Math.max(2, nbPoules * qpp)
    const bracketSize = Math.pow(2, Math.ceil(Math.log2(nbQualifies)))

    // Un tour s'affiche s'il est prevu par la config OU s'il existe deja en base
    const showHuit = bracketSize >= 16 || has8
    const showQuart = bracketSize >= 8 || hasQ
    const showDemi = bracketSize >= 4 || hasD
    const anyFinalsStarted = has8 || hasQ || hasD || hasF

    const steps = directElim ? [] : [
      { id: 'poules', label: 'Poules', done: poulesDone, current: !poulesDone && !anyFinalsStarted },
    ]
    if (showHuit) steps.push({ id: 'huit', label: '8e', done: _8Done, current: has8 && !_8Done })
    if (showQuart) steps.push({ id: 'quarts', label: 'Quarts', done: qDone, current: hasQ && !qDone })
    if (showDemi) steps.push({ id: 'demis', label: 'Demis', done: dDone, current: hasD && !dDone })
    steps.push({ id: 'finale', label: 'Finale', done: fDone, current: hasF && !fDone })
    return steps
  }, [matches, teams.length, tournament?.settings])

  const antiRematchInsight = useMemo(() => {
    if (currentPhase !== 'poules' || tournament?.mode === 'melee_tournante') return null
    if (leadersByPoule.length < 2) return null
    if (matches.some(m => ['huitieme', 'quart', 'demi', 'finale'].includes(m.type || ''))) return null
    if (dismissedInsights.has('anti-rematch')) return null
    for (let i = 0; i < leadersByPoule.length; i++) {
      for (let j = i + 1; j < leadersByPoule.length; j++) {
        const t1 = (leadersByPoule[i].leader as any).id
        const t2 = (leadersByPoule[j].leader as any).id
        const rematch = matches.some((m: any) =>
          m.type === 'poule' &&
          ((m.equipe_a_id === t1 && m.equipe_b_id === t2) ||
           (m.equipe_a_id === t2 && m.equipe_b_id === t1))
        )
        if (rematch) return { team1: leadersByPoule[i].leader.name, team2: leadersByPoule[j].leader.name }
      }
    }
    return null
  }, [leadersByPoule, matches, currentPhase, tournament?.mode, dismissedInsights])

  // Mode « Personnalisé » : demander au moteur de générer la manche/phase suivante.
  const [advancingEngine, setAdvancingEngine] = useState(false)
  const advanceEngine = async () => {
    if (!tournament) return
    setAdvancingEngine(true)
    try {
      const res = await fetch(`/api/tournois/${tournament.id}/engine-advance`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { showError(data.error || 'Échec de la génération de la manche suivante.'); return }
      if (data.waiting) { showWarning('Saisis d\'abord tous les scores de la manche en cours.'); return }
      if (data.done) {
        // Tournoi terminé : clôturer (déclenche le cumul d'historique de niveau).
        await fetch(`/api/tournois/${tournament.id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ status: 'termine' }),
        })
        showSuccess('Tournoi terminé — classement final disponible.')
      } else {
        showSuccess(`Manche suivante générée (${data.matches_created} match(s)).`)
      }
      await loadTournamentData()
    } catch {
      showError('Erreur lors de la génération de la manche suivante.')
    } finally {
      setAdvancingEngine(false)
    }
  }

  const handleStartTournament = async () => {
    if (!tournament) return
    if (teams.length < MIN_TEAMS_TO_START) { showError(`Minimum ${MIN_TEAMS_TO_START} équipes requises. Vous avez ${teams.length} équipe(s).`); return }
    try {
      // Mêlée tournante & Personnalisé : les matchs de la 1re manche sont créés à la
      // création du tournoi (pas de poules à générer ici).
      if (tournament.mode !== 'melee_tournante' && tournament.mode !== 'personnalise') {
        const partiesMode = !!tournament.settings.nombreParties
        if (tournament.settings.eliminationDirecte) {
          // Élimination directe : le tableau est tiré au sort au démarrage.
          const hasBracket = matches.some(m => ['huitieme', 'quart', 'demi', 'finale', 'bye'].includes(m.type || '') || (m.type || '').startsWith('de:'))
          if (!hasBracket) {
            const ok = await generateEliminationPhases()
            if (!ok) { showError('Le tableau n\'a pas pu être tiré — le tournoi n\'a pas démarré.'); return }
          }
        } else if (partiesMode) {
          // MODE « N PARTIES » à équipes fixes : la partie 1 est un match par équipe
          // (adversaires tirés), pas des poules. Généré seulement si rien n'existe.
          if (matches.length === 0) {
            const ok = await generatePartie(1)
            if (!ok) { showError('La partie 1 n\'a pas pu être générée — le tournoi n\'a pas démarré.'); return }
          }
        } else {
          // FIX : (re)générer les poules si aucune n'existe OU si des équipes ont été
          // ajoutées après coup et ne sont couvertes par aucun match (équipe orpheline).
          const pouleMatches = matches.filter(m => m.type === 'poule')
          const covered = new Set<string>()
          pouleMatches.forEach(m => {
            if (m.equipe_a_id) covered.add(m.equipe_a_id)
            if (m.equipe_b_id) covered.add(m.equipe_b_id)
          })
          const allTeamsCovered = teams.every(t => covered.has(t.id))
          if (pouleMatches.length === 0 || !allTeamsCovered) {
            // FIX : ne PAS démarrer si la génération échoue (sinon tournoi en_cours sans matchs)
            const ok = await generatePoules()
            if (!ok) { showError('Les poules n\'ont pas pu être générées — le tournoi n\'a pas démarré.'); return }
          }
        }
      }
      const response = await fetch(`/api/tournois/${tournament.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: 'en_cours' })
      })
      if (response.ok) { setTournament({ ...tournament, status: 'en_cours' }); setShowStartModal(false) }
      else { showError('Échec du démarrage du tournoi.') }
    } catch (error) {
      console.error('Erreur démarrage tournoi:', error)
      showError('Erreur lors du démarrage du tournoi.')
    }
  }

  // Met à jour le statut du tournoi (clôture / réouverture) via l'API
  const updateTournamentStatus = async (status: 'en_cours' | 'termine') => {
    if (!tournament) return false
    try {
      const response = await fetch(`/api/tournois/${tournament.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status })
      })
      if (!response.ok) { showError('Échec de la mise à jour du tournoi.'); return false }
      setTournament({ ...tournament, status })
      return true
    } catch (error) {
      console.error('Erreur mise à jour statut tournoi:', error)
      showError('Erreur lors de la mise à jour du tournoi.')
      return false
    }
  }

  // Clôture le tournoi. En mêlée tournante, le classement individuel devient le résultat final.
  const handleFinishTournament = async () => {
    if (!tournament) return
    setShowActionsMenu(false)
    const isMelee = tournament.mode === 'melee_tournante'
    const ok = await confirm({
      title: 'Clôturer le tournoi',
      message: isMelee
        ? 'Le tournoi sera figé et le classement individuel deviendra le résultat final. Plus aucune rotation ne sera possible.'
        : 'Le tournoi sera marqué comme terminé. Tu pourras toujours le rouvrir ensuite.',
      confirmText: 'Clôturer',
      variant: 'warning'
    })
    if (!ok) return
    if (await updateTournamentStatus('termine')) {
      showSuccess('Tournoi clôturé.')
      await loadTournamentData()
    }
  }

  // Rouvre un tournoi clôturé (repasse en cours)
  const handleReopenTournament = async () => {
    if (!tournament) return
    setShowActionsMenu(false)
    const ok = await confirm({
      title: 'Rouvrir le tournoi',
      message: 'Le tournoi repassera « en cours ». Tu pourras de nouveau saisir des scores et, en mêlée tournante, lancer des rotations.',
      confirmText: 'Rouvrir',
      variant: 'warning'
    })
    if (!ok) return
    if (await updateTournamentStatus('en_cours')) {
      showSuccess('Tournoi rouvert.')
      await loadTournamentData()
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center">
        <div className="text-center">
          <Loader className="w-7 h-7 animate-spin mx-auto text-petanque-vert" />
          <p className="mt-4 text-sm text-petanque-bois">Chargement…</p>
        </div>
      </div>
    )
  }

  if (!tournament) {
    return (
      <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center">
        <div className="text-center max-w-sm">
          <p className="text-2xl font-medium text-petanque-vert-fonce mb-2">Tournoi introuvable</p>
          <p className="text-sm text-petanque-bois mb-6">Ce tournoi n\u2019existe plus ou tu n\u2019y as pas accès.</p>
          <Button variant="primary" onClick={() => router.push('/dashboard')}>
            Retour au tableau de bord
          </Button>
        </div>
      </div>
    )
  }

  const isAdmin = canManage  // alias pour compat (fourni par useEffectiveRole)
  // Mode choisi : guider vers la composition tant qu'il manque des équipes
  const needsTeams = tournament.mode === 'choisi' && teams.length < MIN_TEAMS_TO_START
  const statusLabel = tournament.status === 'preparation' ? 'Préparation' : tournament.status === 'en_cours' ? 'En cours' : 'Terminé'
  const formatLabel = tournament.format === 'tete_a_tete' ? 'Tête-à-tête' : tournament.format === 'doublette' ? 'Doublettes' : 'Triplettes'
  const isMelee = tournament.mode === 'melee_tournante'
  // Mode personnalisé : le moteur décrit la structure. En « manches libres », il n'y a
  // ni poules ni phases finales → on adapte les libellés (pas de stepper poules→finale).
  const isPersonnalise = tournament.mode === 'personnalise'
  const engineRounds = isPersonnalise && (tournament.settings?.ruleEngine as { phases?: { type: string }[] } | undefined)?.phases?.[0]?.type === 'rounds'
  const engineRemixed = isPersonnalise && (tournament.settings?.ruleEngine as { formation?: { method?: string } } | undefined)?.formation?.method === 'remixed'
  // Mode « N parties » (mêlée fixe/tournante) : structure en parties, PAS en poules →
  // on coupe le vocabulaire « poules » (entête, stepper, composition).
  const partiesMode = !!tournament.settings?.nombreParties
  // Structure sans poules ni phases finales (parties libres / manches du moteur).
  const noPouleStructure = engineRounds || partiesMode
  const structureLabel = engineRounds ? 'Manches' : 'Parties'
  const modeLabel = tournament.mode === 'choisi' ? 'choisi'
    : tournament.mode === 'melee_fixe' ? 'mêlée fixe'
    : tournament.mode === 'personnalise' ? 'personnalisé'
    : 'mêlée tournante'
  // En mêlée tournante, le nombre d'équipes cumule les rotations (R1-, R2-, …) → ne pas l'afficher.
  // On affiche le nombre réel de joueurs + la rotation courante.
  const playerCount = Array.isArray(tournament.settings?.players)
    ? (tournament.settings.players as string[]).length
    : teams.length

  // Section helper
  const sections: { id: ActiveSection; label: string; meta?: string }[] = [
    { id: 'apercu', label: 'Aperçu' },
    { id: 'matchs', label: 'Tous les matchs', meta: `${matches.length}` },
    { id: 'classement', label: 'Classement', meta: `${teams.length} équipes` },
    { id: 'equipes', label: 'Équipes', meta: `${teams.length}` },
    ...(userPlan === 'club' ? [{ id: 'stats' as ActiveSection, label: 'Stats' }] : [])
  ]

  return (
    <div className="min-h-screen bg-petanque-sable-pale">
      {/* HEADER compact */}
      <header className="sticky top-0 z-50 bg-petanque-sable-pale/85 backdrop-blur-xl border-b border-petanque-sable-bord/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4 h-14">
            <button
              onClick={() => router.push('/dashboard')}
              className="text-sm text-petanque-bois hover:text-petanque-vert-fonce font-medium flex items-center gap-1"
            >
              <span>←</span><span className="hidden sm:inline">Retour</span>
            </button>
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="text-sm sm:text-base font-medium text-petanque-vert-fonce truncate">
                {tournament.name}
              </h1>
              <span className="text-petanque-sable-bord">·</span>
              {tournament.status === 'en_cours' && realtimeConnected ? (
                <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-petanque-vert font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-petanque-vert animate-pulse"></span>
                  En direct
                </span>
              ) : (
                <span className="text-[10px] uppercase tracking-wider text-petanque-bois font-medium">
                  {statusLabel}
                </span>
              )}
            </div>
            <div className="relative flex-shrink-0">
              <button
                onClick={() => setShowActionsMenu(v => !v)}
                aria-haspopup="menu"
                aria-expanded={showActionsMenu}
                aria-label="Actions du tournoi"
                className="w-8 h-8 border border-petanque-sable-bord/60 bg-white rounded-lg text-petanque-bois hover:text-petanque-vert-fonce flex items-center justify-center text-sm"
              >⋯</button>
              {showActionsMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowActionsMenu(false)} />
                  <div className="absolute right-0 top-full mt-1 bg-white border border-petanque-sable-bord rounded-lg shadow-lg py-1 z-50 min-w-[220px]">
                    {isAdmin && tournament.status === 'en_cours' && (
                      <button
                        onClick={handleFinishTournament}
                        className="w-full text-left px-3 py-2.5 text-sm text-petanque-vert-fonce hover:bg-petanque-sable-pale flex items-start gap-2.5"
                      >
                        <Flag className="w-4 h-4 mt-0.5 flex-shrink-0 text-petanque-cochonnet" />
                        <span>
                          <span className="block font-medium">Clôturer le tournoi</span>
                          <span className="block text-[11px] text-petanque-bois">
                            {tournament.mode === 'melee_tournante'
                              ? 'Fige le classement individuel comme résultat final'
                              : 'Marque le tournoi comme terminé'}
                          </span>
                        </span>
                      </button>
                    )}
                    {isAdmin && tournament.status === 'termine' && (
                      <button
                        onClick={handleReopenTournament}
                        className="w-full text-left px-3 py-2.5 text-sm text-petanque-vert-fonce hover:bg-petanque-sable-pale flex items-start gap-2.5"
                      >
                        <Refresh className="w-4 h-4 mt-0.5 flex-shrink-0 text-petanque-vert" />
                        <span className="font-medium">Rouvrir le tournoi</span>
                      </button>
                    )}
                    <button
                      onClick={() => { setShowActionsMenu(false); router.push(`/tournoi/${tournament.id}/export`) }}
                      className="w-full text-left px-3 py-2.5 text-sm text-petanque-vert-fonce hover:bg-petanque-sable-pale flex items-center gap-2.5"
                    >
                      <Grid className="w-4 h-4 flex-shrink-0 text-petanque-bois" />
                      <span className="font-medium">Exporter / imprimer</span>
                    </button>
                    {!isAdmin && tournament.status !== 'termine' && (
                      <p className="px-3 py-2 text-[11px] text-petanque-bois italic">Aucune autre action disponible</p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>
      <TournamentSubNav
        tournoiId={tournament.id}
        mode={tournament.mode}
        currentPage="apercu"
        currentSection={activeSection}
        onSectionChange={(id) => setActiveSection(id as any)}
        userPlan={userPlan}
        baseRole={baseRole}
        viewRole={viewRole}
        setViewRole={(role) => setPreviewRole(role === 'organisateur' ? null : role)}
        isPreviewMode={isPreviewMode}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">

        {/* APERÇU */}
        {activeSection === 'apercu' && (
          <div>
            {/* Hero contextuel */}
            <FadeIn>
              <p className="text-[11px] font-medium text-petanque-bois uppercase tracking-[0.18em] mb-3">
                {tournament.status === 'preparation' ? 'En préparation' :
                 tournament.status === 'en_cours' ? `En cours · ${noPouleStructure ? structureLabel : currentPhase === 'poules' ? 'Phase de poules' : currentPhase === 'elimination' ? 'Phases finales' : 'Finale'}` :
                 'Tournoi terminé'}
              </p>
              <h2 className="text-4xl md:text-5xl font-medium text-petanque-vert-fonce tracking-tight leading-[1.05] mb-3">
                {tournament.status === 'preparation' && (
                  needsTeams ? (
                    <>Compose tes équipes, <span className="accent-italic text-petanque-vert">puis lance la partie.</span></>
                  ) : (
                    <>Tout est prêt, <span className="accent-italic text-petanque-vert">démarre quand tu veux.</span></>
                  )
                )}
                {tournament.status === 'en_cours' && liveMatches.length > 0 && (
                  <>{liveMatches.length} match{liveMatches.length > 1 ? 's' : ''} en parallèle, <span className="accent-italic text-petanque-vert">{noPouleStructure ? (engineRounds ? 'les manches avancent.' : 'les parties avancent.') : currentPhase === 'poules' ? 'la phase de poules avance.' : 'phases finales.'}</span></>
                )}
                {tournament.status === 'en_cours' && liveMatches.length === 0 && (
                  <>Tour en attente, <span className="accent-italic text-petanque-vert">prochain tour à lancer.</span></>
                )}
                {tournament.status === 'termine' && (
                  <>Champions, <span className="accent-italic text-petanque-vert">le podium est fait.</span></>
                )}
              </h2>
              <p className="text-base text-petanque-bois">
                Mode <span className="text-petanque-vert font-medium">{modeLabel}</span>
                {' · '}{formatLabel}
                {' · '}{isMelee
                  ? <>{playerCount} joueur{playerCount > 1 ? 's' : ''}{tournament.status !== 'preparation' ? (tournament.settings.nombreParties ? ` · Partie ${Math.min(currentRotation, tournament.settings.nombreParties)} / ${tournament.settings.nombreParties}` : ` · Rotation ${currentRotation}`) : ''}</>
                  : engineRemixed
                  ? <>{playerCount} joueur{playerCount > 1 ? 's' : ''}</>
                  : tournament.format === 'tete_a_tete'
                  ? <>{teams.length} joueur{teams.length > 1 ? 's' : ''}</>
                  : <>{teams.length} équipe{teams.length > 1 ? 's' : ''}</>}
                {' · '}{tournament.settings.terrains} terrain{tournament.settings.terrains > 1 ? 's' : ''}
              </p>
            </FadeIn>

            {/* Stepper de phases (en_cours et termine seulement, pas mêlée tournante) */}
            {tournament.status !== 'preparation' && tournament.mode !== 'melee_tournante' && !noPouleStructure && phasesSteps.length > 0 && (
              <FadeIn delay={80}>
                <div className="relative my-8 border-y border-petanque-sable-bord/50">
                <div className="py-5 flex items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pr-4">
                  {phasesSteps.map((step, i) => (
                    <div
                      key={step.id}
                      onClick={(step.done || step.current) ? () => {
                        if (step.id === 'poules') setActiveSection('classement')
                        else router.push(`/tournoi/${tournament.id}/bracket`)
                      } : undefined}
                      className={`flex items-center flex-shrink-0 ${(step.done || step.current) ? 'cursor-pointer hover:opacity-75 transition-opacity' : ''}`}
                    >
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[10px] font-medium ${
                        step.current ? 'bg-petanque-vert text-petanque-sable ring-4 ring-petanque-vert/20' :
                        step.done ? 'bg-petanque-vert text-petanque-sable' :
                        'bg-white border border-petanque-sable-bord text-petanque-bois/60'
                      }`}>
                        {step.done ? '✓' : i + 1}
                      </div>
                      <span className={`text-[10px] sm:text-[11px] uppercase tracking-wider ml-2 sm:ml-2.5 ${
                        step.current ? 'text-petanque-vert-fonce font-medium' : 'text-petanque-bois'
                      }`}>
                        {step.label}
                      </span>
                      {i < phasesSteps.length - 1 && (
                        <div className={`w-5 sm:w-12 md:w-16 h-px mx-2 sm:mx-3 ${step.done ? 'bg-petanque-vert' : 'bg-petanque-sable-bord'}`}></div>
                      )}
                    </div>
                  ))}
                </div>
                <span className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-petanque-sable-pale to-transparent sm:hidden"></span>
                </div>
              </FadeIn>
            )}

            {/* Action requise — préparation : composer les équipes OU démarrer */}
            {tournament.status === 'preparation' && isAdmin && (
              <FadeIn delay={120}>
                {needsTeams ? (
                  <div className="bg-petanque-cochonnet/10 border border-petanque-cochonnet/40 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-cochonnet-fonce mb-1">Action requise</p>
                      <p className="text-sm text-petanque-vert-fonce">
                        {teams.length === 0
                          ? "Aucune équipe pour l'instant. Compose tes équipes pour pouvoir démarrer."
                          : `${teams.length} équipe${teams.length > 1 ? 's' : ''} composée${teams.length > 1 ? 's' : ''} · il en faut au moins ${MIN_TEAMS_TO_START} pour démarrer.`}
                      </p>
                    </div>
                    <Button variant="primary" onClick={() => { setActiveSection('equipes'); setShowTeamFormation(true) }}>
                      <Users className="w-4 h-4 mr-1.5" />Créer les équipes
                    </Button>
                  </div>
                ) : (
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Prêt à démarrer</p>
                      <p className="text-sm text-petanque-vert-fonce">{teams.length} équipes inscrites · Mode et format paramétrés.</p>
                    </div>
                    <Button variant="primary" onClick={() => setShowStartModal(true)}>
                      <Play className="w-4 h-4 mr-1.5" />Démarrer le tournoi
                    </Button>
                  </div>
                )}
              </FadeIn>
            )}

            {/* Action requise — phases finales à générer (pas en « N parties », ni en mode
                personnalisé où c'est le moteur qui pilote l'avance). */}
            {tournament.status === 'en_cours' && isAdmin && tournament.mode !== 'melee_tournante' && !isPersonnalise && !tournament.settings.nombreParties &&
             matches.some(m => m.type === 'poule' && m.status === 'termine') &&
             matches.filter(m => m.type === 'poule').every(m => m.status === 'termine') &&
             !matches.some(m => ['huitieme', 'quart', 'demi', 'finale'].includes(m.type || '')) && (
              <FadeIn delay={120}>
                <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Prochaine étape</p>
                    <p className="text-sm text-petanque-vert-fonce">Toutes les poules ont fini. Génère les phases finales pour continuer.</p>
                  </div>
                  <Button variant="primary" onClick={async () => { await generateEliminationPhases(); router.push(`/tournoi/${tournament.id}/bracket`) }}>
                    <Flag className="w-4 h-4 mr-1.5" />Lancer les phases finales →
                  </Button>
                </div>
              </FadeIn>
            )}

            {/* Action requise — quarts/demis/finale (piloté par le moteur en mode perso) */}
            {tournament.status === 'en_cours' && isAdmin && !isPersonnalise && (() => {
              const huit = matches.filter(m => m.type === 'huitieme')
              const quart = matches.filter(m => m.type === 'quart')
              const demi = matches.filter(m => m.type === 'demi')
              const allHuit = huit.length > 0 && huit.every(m => m.status === 'termine')
              const allQuart = quart.length > 0 && quart.every(m => m.status === 'termine')
              const noQuart = quart.length === 0
              const noDemi = demi.length === 0
              if (allHuit && noQuart) return { label: 'Lancer les quarts', action: generateNextEliminationRound }
              if (allQuart && noDemi) return { label: 'Lancer les demi-finales', action: generateNextEliminationRound }
              if (demi.filter(m => m.status === 'termine').length === 2 && !matches.some(m => m.type === 'finale')) return { label: 'Lancer la finale', action: generateFinales }
              return null
            })() && (() => {
              const next = (() => {
                const huit = matches.filter(m => m.type === 'huitieme')
                const quart = matches.filter(m => m.type === 'quart')
                const demi = matches.filter(m => m.type === 'demi')
                const allHuit = huit.length > 0 && huit.every(m => m.status === 'termine')
                const allQuart = quart.length > 0 && quart.every(m => m.status === 'termine')
                const noQuart = quart.length === 0
                const noDemi = demi.length === 0
                if (allHuit && noQuart) return { label: 'Lancer les quarts', action: generateNextEliminationRound }
                if (allQuart && noDemi) return { label: 'Lancer les demi-finales', action: generateNextEliminationRound }
                if (demi.filter(m => m.status === 'termine').length === 2 && !matches.some(m => m.type === 'finale')) return { label: 'Lancer la finale', action: generateFinales }
                return null
              })()
              return (
                <FadeIn delay={120}>
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Prochaine étape</p>
                      <p className="text-sm text-petanque-vert-fonce">Le tour précédent est terminé.</p>
                    </div>
                    <Button variant="primary" onClick={async () => { await next!.action(); router.push(`/tournoi/${tournament.id}/bracket`) }}>
                      <Flag className="w-4 h-4 mr-1.5" />{next!.label} →
                    </Button>
                  </div>
                </FadeIn>
              )
            })()}

            {/* Phase finale : matchs en attente d'etre joues */}
            {tournament.status === 'en_cours' && isAdmin && (() => {
              const finalsTypes = ['huitieme', 'quart', 'demi', 'finale']
              const playable = matches.filter(m =>
                finalsTypes.includes(m.type || '') && m.status === 'a_jouer'
              )
              if (playable.length === 0) return null
              const phaseType = playable.some(m => m.type === 'finale') ? 'finale'
                : playable.some(m => m.type === 'demi') ? 'demi'
                : playable.some(m => m.type === 'quart') ? 'quart'
                : 'huitieme'
              const count = playable.filter(m => m.type === phaseType).length
              const labels: Record<string, [string, string]> = {
                huitieme: ['huitième de finale', 'huitièmes de finale'],
                quart: ['quart de finale', 'quarts de finale'],
                demi: ['demi-finale', 'demi-finales'],
                finale: ['finale', 'finales']
              }
              const [singular, plural] = labels[phaseType]
              const phaseLabel = count > 1 ? plural : singular
              return (
                <FadeIn delay={120}>
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Matchs en attente</p>
                      <p className="text-sm text-petanque-vert-fonce">{count} {phaseLabel} à jouer.</p>
                    </div>
                    <Button variant="primary" onClick={() => router.push(`/tournoi/${tournament.id}/bracket`)}>
                      <Flag className="w-4 h-4 mr-1.5" />Voir la phase finale →
                    </Button>
                  </div>
                </FadeIn>
              )
            })()}

            {/* Insight anti-rematch */}
            {antiRematchInsight && isAdmin && (
              <FadeIn delay={140}>
                <div className="bg-white border border-petanque-sable-bord/60 rounded-xl px-4 py-3 mb-8 flex items-start gap-3">
                  <span className="w-5 h-5 rounded-full bg-petanque-sable-pale flex items-center justify-center text-[12px] font-medium text-petanque-vert italic font-serif flex-shrink-0 mt-0.5">i</span>
                  <div className="flex-1">
                    <p className="text-sm text-petanque-vert-fonce leading-relaxed">
                      {antiRematchInsight.team1} et {antiRematchInsight.team2} se sont déjà affrontés en poule.{' '}
                      <span className="accent-italic text-petanque-bois">Veux-tu éviter ce rematch en quart ?</span>
                    </p>
                    <div className="flex gap-4 mt-2">
                      <button className="text-xs text-petanque-vert font-medium hover:text-petanque-vert-fonce">Oui, éviter</button>
                      <button onClick={() => setDismissedInsights(s => new Set(s).add('anti-rematch'))} className="text-xs text-petanque-bois hover:text-petanque-vert-fonce">Garder le tirage classique</button>
                    </div>
                  </div>
                </div>
              </FadeIn>
            )}

            {/* Mêlée tournante : action rotation / parties */}
            {tournament.mode === 'melee_tournante' && tournament.status === 'en_cours' && isAdmin && (() => {
              const nbParties = tournament.settings.nombreParties || 0
              const partiesDone = nbParties > 0 && currentRotation >= nbParties
              if (partiesDone) {
                return (
                  <FadeIn delay={140}>
                    <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Toutes les parties jouées</p>
                        <p className="text-sm text-petanque-vert-fonce">Les {nbParties} parties sont terminées. Clôture pour figer le classement, ou consulte-le dès maintenant.</p>
                      </div>
                      <Button variant="primary" onClick={() => setActiveSection('classement')}>
                        <Flag className="w-4 h-4 mr-1.5" />Voir le classement
                      </Button>
                    </div>
                  </FadeIn>
                )
              }
              return (
                <FadeIn delay={140}>
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">{nbParties > 0 ? `Partie ${currentRotation} / ${nbParties}` : 'Rotation'}</p>
                      <p className="text-sm text-petanque-vert-fonce">{nbParties > 0 ? 'Une fois cette partie terminée, lance la suivante (équipes et adversaires re-tirés).' : 'Régénère les équipes pour le prochain tour.'}</p>
                    </div>
                    <Button variant="primary" onClick={reformTeamsForRotation} disabled={!isRotationAvailable}>
                      <Shuffle className="w-4 h-4 mr-1.5" />{nbParties > 0 ? `Lancer la partie ${currentRotation + 1}` : 'Nouvelle rotation'}
                    </Button>
                  </div>
                </FadeIn>
              )
            })()}

            {/* Équipes fixes (choisi / mêlée simple) en mode « N parties » */}
            {tournament.mode !== 'melee_tournante' && !!tournament.settings.nombreParties && tournament.status === 'en_cours' && isAdmin && (() => {
              const N = tournament.settings.nombreParties as number
              const pm = matches.filter(m => m.type === 'poule')
              const currentPartie = pm.reduce((mx, m) => Math.max(mx, m.tour || 1), 0) || 1
              const currentDone = pm.some(m => m.tour === currentPartie) && pm.filter(m => m.tour === currentPartie).every(m => m.status === 'termine')
              const partiesDone = currentPartie >= N && currentDone
              return (
                <FadeIn delay={140}>
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">{partiesDone ? 'Toutes les parties jouées' : `Partie ${currentPartie} / ${N}`}</p>
                      <p className="text-sm text-petanque-vert-fonce">
                        {partiesDone
                          ? `Les ${N} parties sont terminées. Consulte le classement par équipe.`
                          : 'Une fois cette partie terminée, lance la suivante (mêmes équipes, adversaires re-tirés).'}
                      </p>
                    </div>
                    {partiesDone ? (
                      <Button variant="primary" onClick={() => setActiveSection('classement')}>
                        <Flag className="w-4 h-4 mr-1.5" />Voir le classement
                      </Button>
                    ) : (
                      <Button variant="primary" onClick={() => generatePartie(currentPartie + 1)} disabled={!currentDone}>
                        <Shuffle className="w-4 h-4 mr-1.5" />Lancer la partie {currentPartie + 1}
                      </Button>
                    )}
                  </div>
                </FadeIn>
              )
            })()}

            {/* MODE PERSONNALISÉ : avance pilotée par le moteur de règles libre */}
            {tournament.mode === 'personnalise' && tournament.status === 'en_cours' && isAdmin && (() => {
              const allScored = matches.length > 0 && matches.every(m => !m.equipe_b_id || m.status === 'termine')
              return (
                <FadeIn delay={140}>
                  <div className="bg-petanque-vert-pale/30 border border-petanque-vert/30 rounded-xl px-5 py-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] font-medium text-petanque-vert-fonce mb-1">Moteur de règles libre</p>
                      <p className="text-sm text-petanque-vert-fonce">
                        {allScored
                          ? 'Manche terminée. Génère la suivante — le moteur applique tes règles (formation, adversaires, phases).'
                          : 'Saisis les scores de la manche en cours, puis génère la suivante.'}
                      </p>
                    </div>
                    <Button variant="primary" onClick={advanceEngine} disabled={!allScored || advancingEngine} loading={advancingEngine}>
                      <Shuffle className="w-4 h-4 mr-1.5" />Manche suivante
                    </Button>
                  </div>
                </FadeIn>
              )
            })()}

            {/* EN CE MOMENT */}
            {tournament.status === 'en_cours' && liveMatches.length > 0 && (
              <FadeIn delay={160}>
                <div className="mt-14">
                  <div className="flex items-baseline justify-between mb-4">
                    <p className="text-[10px] font-medium text-petanque-bois uppercase tracking-[0.16em]">En ce moment</p>
                    <button onClick={() => setActiveSection('matchs')} className="text-xs text-petanque-vert hover:text-petanque-vert-fonce">Tous les matchs →</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {liveMatches.map(match => (
                      <MatchCard
                        key={match.id}
                        match={match}
                        maxPoints={tournament.settings.maxPoints || 13}
                        isOrganizer={isAdmin}
                        getTeamPlayers={getTeamPlayers}
                        onAssignTerrain={assignTerrain}
                        availableTerrains={tournament.settings.terrains}
                        terrainNames={tournament.settings.terrainNames}
                        onWarning={showWarning}
                      />
                    ))}
                  </div>
                </div>
              </FadeIn>
            )}

            {tournament.status === 'en_cours' && currentPhase === 'poules' && tournament.mode !== 'melee_tournante' && !noPouleStructure && leadersByPoule.length > 0 && teamsByPoule && !matches.some(m => m.type === 'poule' && m.status === 'termine') && (
              <FadeIn delay={200}>
                <div className="mt-14">
                  <div className="flex items-baseline justify-between mb-4">
                    <p className="text-[10px] font-medium text-petanque-bois uppercase tracking-[0.16em]">Composition des poules</p>
                    <button onClick={() => setActiveSection('classement')} className="text-xs text-petanque-vert hover:text-petanque-vert-fonce">Voir les équipes →</button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {Object.keys(teamsByPoule).sort().map(poule => (
                      <div key={poule} className="bg-white border border-petanque-sable-bord/60 border-l-[3px] border-l-petanque-bois/40 rounded-r-lg p-4">
                        <p className="font-mono text-[9px] text-petanque-bois uppercase tracking-[0.18em] mb-2">Poule {poule}</p>
                        <ul className="space-y-1">
                          {teamsByPoule[poule].map((t: any, i: number) => (
                            <li key={i} className="text-sm text-petanque-vert-fonce truncate">{t.name}</li>
                          ))}
                        </ul>
                        <p className="font-mono text-[9px] text-petanque-bois mt-2 italic">Aucun match joué</p>
                      </div>
                    ))}
                  </div>
                </div>
              </FadeIn>
            )}

            {/* LEADERS de chaque poule */}
            {tournament.status === 'en_cours' && currentPhase === 'poules' && tournament.mode !== 'melee_tournante' && !noPouleStructure && leadersByPoule.length > 0 && matches.some(m => m.type === 'poule' && m.status === 'termine') && (
              <FadeIn delay={200}>
                <div className="mt-14">
                  <div className="flex items-baseline justify-between mb-4">
                    <p className="text-[10px] font-medium text-petanque-bois uppercase tracking-[0.16em]">Leaders de chaque poule</p>
                    <button onClick={() => setActiveSection('classement')} className="text-xs text-petanque-vert hover:text-petanque-vert-fonce">Classement complet →</button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {leadersByPoule.map(({ poule, leader }) => (
                      <div key={poule} className="bg-white border border-petanque-sable-bord/60 border-l-[3px] border-l-petanque-vert rounded-r-lg p-4">
                        <p className="font-mono text-[9px] text-petanque-bois uppercase tracking-[0.18em] mb-1">Poule {poule}</p>
                        <p className="text-base font-medium text-petanque-vert-fonce truncate mb-1">{leader.name}</p>
                        <p className="font-mono text-[10px] text-petanque-bois">
                          {leader.victories || 0}V {leader.draws ? `${leader.draws}N ` : ''}{leader.defeats || 0}D · {(leader.pointsFor || 0) - (leader.pointsAgainst || 0) >= 0 ? '+' : ''}{(leader.pointsFor || 0) - (leader.pointsAgainst || 0)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </FadeIn>
            )}

            {/* Mêlée tournante : top individuel */}
            {(tournament.mode === 'melee_tournante' || engineRemixed) && tournament.status === 'en_cours' && individualRankings.length > 0 && (
              <FadeIn delay={200}>
                <div className="mt-14">
                  <div className="flex items-baseline justify-between mb-4">
                    <p className="text-[10px] font-medium text-petanque-bois uppercase tracking-[0.16em]">Top 5 individuel</p>
                    <button onClick={() => setActiveSection('classement')} className="text-xs text-petanque-vert hover:text-petanque-vert-fonce">Classement complet →</button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                    {individualRankings.slice(0, 5).map((p, i) => (
                      <div key={p.id} className="bg-white border border-petanque-sable-bord/60 border-l-[3px] border-l-petanque-vert rounded-r-lg p-4">
                        <p className="font-mono text-[9px] text-petanque-bois uppercase tracking-[0.18em] mb-1">#{String(i + 1).padStart(2, '0')}</p>
                        <p className="text-base font-medium text-petanque-vert-fonce truncate mb-1">{p.name}</p>
                        <p className="font-mono text-[10px] text-petanque-bois">{p.victories}V · {p.points} pts</p>
                      </div>
                    ))}
                  </div>
                </div>
              </FadeIn>
            )}

            {/* PODIUM (terminé) — en mêlée tournante, le podium = classement individuel */}
            {tournament.status === 'termine' && (
              <FadeIn delay={160}>
                <div className="mt-10 grid grid-cols-3 gap-4">
                  {[
                    { rank: 1, label: 'Champion', boule: 'acier' as const },
                    { rank: 2, label: '2e place', boule: 'cochonnet' as const },
                    { rank: 3, label: '3e place', boule: 'vert' as const },
                  ].map((p, i) => {
                    const winner = (isMelee || engineRemixed) ? individualRankings[i] : finalPodium[i]
                    if (!winner) return null
                    return (
                      <div key={p.rank} className="bg-white border border-petanque-sable-bord/60 rounded-xl p-5 text-center">
                        <p className="font-mono text-[10px] text-petanque-bois uppercase tracking-[0.18em] mb-3">{p.label}</p>
                        <div className="flex justify-center mb-3">
                          <BouleSvg size={56} variant={p.boule} stries />
                        </div>
                        <p className="text-base font-medium text-petanque-vert-fonce truncate">{winner.name}</p>
                      </div>
                    )
                  })}
                </div>
                <div className="text-center mt-6">
                  {(isMelee || engineRemixed) ? (
                    <Button variant="primary" onClick={() => setActiveSection('classement')}>
                      <Trophy className="w-4 h-4 mr-1.5" />Voir le classement complet
                    </Button>
                  ) : (
                    <Button variant="primary" onClick={() => router.push(`/tournoi/${tournament.id}/podium`)}>
                      <Trophy className="w-4 h-4 mr-1.5" />Voir le podium détaillé
                    </Button>
                  )}
                </div>
              </FadeIn>
            )}

            {/* ACTIVITE RECENTE */}
            {recentActivity.length > 0 && (
              <FadeIn delay={240}>
                <div className="mt-14">
                  <p className="text-[10px] font-medium text-petanque-bois uppercase tracking-[0.16em] mb-4">Activité récente</p>
                  <div className="flex flex-col">
                    {recentActivity.map((m: any, i) => {
                      // Mêlée tournante : le nom technique (« R2-Équipe 3 ») ne parle à
                      // personne — on affiche le(s) joueur(s) de l'équipe éphémère.
                      const teamLabel = (teamId: string, fallback: string) => {
                        const t = teams.find(tt => tt.id === teamId)
                        if (!t) return fallback
                        if (isMelee && t.equipes_joueurs?.length) {
                          return t.equipes_joueurs.map(ej => ej.joueur?.name).filter(Boolean).join(' & ') || t.name
                        }
                        return t.name
                      }
                      const eqA = teamLabel(m.equipe_a_id, 'Équipe A')
                      const eqB = teamLabel(m.equipe_b_id, 'Équipe B')
                      const winner = m.score_a > m.score_b ? eqA : eqB
                      const score = m.score_a > m.score_b ? `${m.score_a}–${m.score_b}` : `${m.score_b}–${m.score_a}`
                      const loser = m.score_a > m.score_b ? eqB : eqA
                      const phaseLabel = (() => {
                        if (m.type === 'poule') return m.poule ? `Poule ${m.poule}` : (engineRounds ? `Manche ${m.tour}` : isMelee ? `Partie ${m.tour}` : 'Poule')
                        if (m.type === 'huitieme') return '8e de finale'
                        if (m.type === 'quart') return 'Quart de finale'
                        if (m.type === 'demi') return 'Demi-finale'
                        if (m.type === 'finale') return 'Finale'
                        if (m.type === 'petite_finale') return 'Petite finale'
                        if (typeof m.type === 'string' && m.type.startsWith('de:')) {
                          if (m.type === 'de:GF2') return 'Grande finale 2'
                          if (m.type === 'de:GF') return 'Grande finale'
                          return m.type.startsWith('de:L') ? 'Repêchages' : 'Tableau principal'
                        }
                        return `Tour ${m.tour}`
                      })()
                      // Exemption (nombre impair d'équipes) : affichage dédié
                      if (m.type === 'exempt') {
                        return (
                          <div key={m.id} className="flex items-center justify-between py-3 border-b border-petanque-sable-bord/40 last:border-b-0 text-sm">
                            <span className="text-petanque-vert-fonce">
                              <span className="text-petanque-bois">Exempte · </span>
                              <span className="font-medium">{eqA}</span> victoire 13–7 (repos)
                            </span>
                            <span className="font-mono text-[11px] text-petanque-bois">{isMelee || engineRounds ? `Partie ${m.tour}` : `Tour ${m.tour}`}</span>
                          </div>
                        )
                      }
                      return (
                        <div key={m.id} className="flex items-center justify-between py-3 border-b border-petanque-sable-bord/40 last:border-b-0 text-sm">
                          <span className="text-petanque-vert-fonce">
                            <span className="text-petanque-bois">Match terminé · </span>
                            <span className="font-medium">{winner}</span> {score} {loser}
                          </span>
                          <span className="font-mono text-[11px] text-petanque-bois">{phaseLabel}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </FadeIn>
            )}

            {/* Empty state si pas encore de matchs et préparation */}
            {tournament.status === 'preparation' && matches.length === 0 && (
              <FadeIn delay={200}>
                <div className="mt-10 text-center py-12 bg-white border border-petanque-sable-bord/60 rounded-xl">
                  <BouleSvg size={48} variant="acier" stries className="mx-auto mb-4" />
                  <p className="text-petanque-bois text-sm">
                    {needsTeams
                      ? "Crée tes équipes dans l'onglet Équipes, puis démarre le tournoi pour générer les matchs."
                      : "Les matchs seront générés automatiquement au démarrage du tournoi."}
                  </p>
                </div>
              </FadeIn>
            )}
          </div>
        )}

        {/* TOUS LES MATCHS - liste pro tailles agrandies */}
        {activeSection === 'matchs' && (() => {
          const isAvenir = (m: any) => m.status !== 'en_cours' && m.status !== 'termine'
          const applyFilter = (list: any[]) => {
            if (matchsFilter === 'all') return list
            if (matchsFilter === 'a_venir') return list.filter(isAvenir)
            return list.filter(m => m.status === matchsFilter)
          }
          const filtered = applyFilter(matches)
          const counts = {
            all: matches.length,
            a_venir: matches.filter(isAvenir).length,
            en_cours: matches.filter(m => m.status === 'en_cours').length,
            termine: matches.filter(m => m.status === 'termine').length,
          }
          return (
            <div>
              {matches.length === 0 ? (
                <div className="text-center py-16">
                  <Flag className="w-14 h-14 mx-auto text-petanque-sable-bord mb-4" />
                  <p className="text-petanque-bois mb-6 text-base">Aucun match généré pour le moment.</p>
                  {isAdmin && tournament.status === 'preparation' && (
                    <Button variant="primary" onClick={generatePoules}>Générer les poules</Button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-8 gap-4 flex-wrap">
                    {/* Préparation : le tirage peut être relancé tant que rien
                        n'est joué (répartition des poules + ordre des matchs). */}
                    {isAdmin && tournament.status === 'preparation' &&
                      matches.some(m => m.type === 'poule') &&
                      !matches.some(m => m.status === 'en_cours' || m.status === 'termine') && (
                      <Button variant="secondary" onClick={generatePoules}>
                        <Refresh className="w-4 h-4 mr-1.5" />Refaire le tirage des poules
                      </Button>
                    )}
                    <div className="flex flex-wrap gap-2.5">
                      {([
                        { id: 'all', label: 'Tous' },
                        { id: 'a_venir', label: 'À venir' },
                        { id: 'en_cours', label: 'En cours' },
                        { id: 'termine', label: 'Terminés' },
                      ] as const).map(f => (
                        <button
                          key={f.id}
                          onClick={() => setMatchsFilter(f.id)}
                          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                            matchsFilter === f.id
                              ? 'bg-petanque-vert text-petanque-sable'
                              : 'bg-white text-petanque-bois border border-petanque-sable-bord/60 hover:border-petanque-vert/40'
                          }`}
                        >
                          {f.label}
                          <span className={`font-mono text-xs ${matchsFilter === f.id ? 'text-petanque-sable/70' : 'text-petanque-bois/60'}`}>{counts[f.id]}</span>
                        </button>
                      ))}
                    </div>
                    <p className="font-mono text-sm text-petanque-bois">
                      {filtered.length} affiché{filtered.length > 1 ? 's' : ''}
                    </p>
                  </div>

                  <div className="bg-white border border-petanque-sable-bord/60 rounded-xl overflow-hidden">
                    {Array.from(new Set(filtered.map((m: any) => m.tour))).sort((a, b) => (a as number) - (b as number)).map((tour, idx) => {
                      const tourMatchs = filtered.filter((m: any) => m.tour === tour)
                      if (tourMatchs.length === 0) return null
                      const tT = tourMatchs.filter((m: any) => m.status === 'termine').length
                      const tEC = tourMatchs.filter((m: any) => m.status === 'en_cours').length
                      const tAV = tourMatchs.filter(isAvenir).length
                      return (
                        <div key={tour as any}>
                          <div className={`bg-petanque-sable-pale px-6 py-3.5 flex items-center justify-between ${idx > 0 ? 'border-t border-petanque-sable-bord/60' : ''}`}>
                            <span className="text-xs uppercase tracking-[0.16em] font-medium text-petanque-bois">Tour {tour as any}</span>
                            <span className="font-mono text-xs text-petanque-bois">
                              {tT > 0 && <>{tT} terminé{tT > 1 ? 's' : ''}</>}
                              {tT > 0 && tEC > 0 && ' · '}
                              {tEC > 0 && <span className="text-petanque-vert">{tEC} en cours</span>}
                              {(tT > 0 || tEC > 0) && tAV > 0 && ' · '}
                              {tAV > 0 && <>{tAV} à venir</>}
                            </span>
                          </div>
                          {tourMatchs.map((match: any) => {
                            const eqA = teams.find(t => t.id === match.equipe_a_id)?.name || 'Équipe A'
                            const isExempt = match.type === 'exempt'
                            const eqB = isExempt ? '💤 Exempte (repos)' : (teams.find(t => t.id === match.equipe_b_id)?.name || 'Équipe B')
                            const hasScore = match.score_a !== null && match.score_b !== null
                            const aLead = hasScore && match.score_a > match.score_b
                            const bLead = hasScore && match.score_b > match.score_a
                            const statusLabel = isExempt ? 'Exempte' : match.status === 'en_cours' ? 'En cours' : match.status === 'termine' ? 'Terminé' : 'À venir'
                            const statusColor = match.status === 'en_cours' ? 'text-petanque-vert' : match.status === 'termine' ? 'text-petanque-bois' : 'text-petanque-cochonnet'
                            return (
                              <button
                                key={match.id}
                                onClick={() => { if (!isExempt) router.push(`/match/${match.id}`) }}
                                className={`w-full px-6 py-5 flex items-center gap-5 border-t border-petanque-sable-bord/40 transition-colors text-left group ${isExempt ? 'cursor-default' : 'hover:bg-petanque-sable-pale/40'}`}
                              >
                                <div className="font-mono text-sm text-petanque-bois w-12 flex-shrink-0">
                                  {match.terrain ? `T${match.terrain}` : '—'}
                                </div>
                                <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-8 gap-y-2">
                                  <div className="flex items-center justify-between gap-3 min-w-0">
                                    <span className={`text-base truncate text-petanque-vert-fonce ${aLead ? 'font-medium' : ''}`}>{eqA}</span>
                                    <span className={`font-mono text-xl flex-shrink-0 ${aLead ? 'text-petanque-vert font-medium' : 'text-petanque-bois'}`}>
                                      {match.score_a ?? '–'}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-3 min-w-0">
                                    <span className={`text-base truncate text-petanque-vert-fonce ${bLead ? 'font-medium' : ''}`}>{eqB}</span>
                                    <span className={`font-mono text-xl flex-shrink-0 ${bLead ? 'text-petanque-vert font-medium' : 'text-petanque-bois'}`}>
                                      {match.score_b ?? '–'}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0 w-28 justify-end">
                                  {match.status === 'en_cours' && <span className="w-1.5 h-1.5 rounded-full bg-petanque-vert animate-pulse"></span>}
                                  <span className={`text-xs uppercase tracking-widest font-medium ${statusColor}`}>
                                    {statusLabel}
                                  </span>
                                </div>
                                <span className="text-petanque-bois/30 flex-shrink-0 group-hover:text-petanque-vert transition-colors text-lg">{isExempt ? '' : '→'}</span>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )
        })()}

        {/* CLASSEMENT */}
        {activeSection === 'classement' && (
          <div>
            {tournament.settings?.fairPlay && (
              <div className="mb-5 flex items-start gap-2.5 bg-petanque-vert-pale/25 border border-petanque-vert/25 rounded-xl px-4 py-3">
                <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center text-[12px] font-serif italic text-petanque-vert flex-shrink-0 mt-0.5">i</span>
                <p className="text-sm text-petanque-vert-fonce leading-relaxed">
                  <span className="font-medium">Mode fair-play actif.</span>{' '}
                  <span className="accent-italic text-petanque-bois">L&apos;écart de points par match est plafonné à ±5 au classement — écraser une équipe ne fait pas monter davantage.</span>
                </p>
              </div>
            )}
            {(tournament.mode === 'melee_tournante' || engineRemixed) ? (
              <PlayerRankingsTable players={individualRankings.map((player: any) => ({
                id: player.id, name: player.name, email: player.email,
                played: player.played, victories: player.victories,
                defeats: player.defeats, draws: player.draws,
                pointsFor: player.pointsFor, pointsAgainst: player.pointsAgainst,
                difference: player.difference, points: player.points
              }))} />
            ) : (
              <div className="space-y-6">
                {Object.keys(teamsByPoule).sort().map(poule => (
                  <StandingsTable
                    key={poule}
                    poule={poule}
                    title={(tournament.settings.nombreParties || engineRounds) ? 'Classement général' : undefined}
                    teams={teamsByPoule[poule].map((t: any) => ({
                      id: t.id, name: t.name, played: t.played || 0,
                      victories: t.victories || 0, defeats: t.defeats || 0, draws: t.draws || 0,
                      pointsFor: t.pointsFor || 0, pointsAgainst: t.pointsAgainst || 0,
                      difference: t.difference || 0,
                      points: (t.victories || 0) * 3 + (t.draws || 0)
                    }))}
                    qualifiedCount={(tournament.settings.nombreParties || engineRounds) ? 0 : (tournament.settings.qualifiedPerPoule || 2)}
                  />
                ))}
                <div className="text-center pt-2">
                  <Button variant="ghost" onClick={() => refreshClassement(loadTournamentData)} disabled={refreshingClassement}>
                    {refreshingClassement ? <Loader className="w-4 h-4 animate-spin mr-2" /> : <Refresh className="w-4 h-4 mr-2" />}
                    Actualiser
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* EQUIPES */}
        {activeSection === 'equipes' && (
          <div className="space-y-6">
            {tournament.mode === 'choisi' && tournament.status === 'preparation' && isAdmin && (
              teams.length === 0 ? (
                <div className="bg-petanque-cochonnet/10 border border-petanque-cochonnet/40 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
                  <div>
                    <p className="text-sm font-medium text-petanque-cochonnet-fonce mb-0.5">Aucune équipe pour l&apos;instant</p>
                    <p className="text-sm text-petanque-bois">Compose tes équipes manuellement — il en faut au moins {MIN_TEAMS_TO_START} pour démarrer.</p>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => setShowTeamFormation(true)}>
                    Composer les équipes
                  </Button>
                </div>
              ) : (
                <div className="bg-petanque-vert-pale/30 border border-petanque-vert/20 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
                  <div>
                    <p className="text-sm font-medium text-petanque-vert-fonce mb-0.5">{teams.length} équipe{teams.length > 1 ? 's' : ''} composée{teams.length > 1 ? 's' : ''}</p>
                    <p className="text-sm text-petanque-bois">
                      {teams.length < MIN_TEAMS_TO_START
                        ? `Encore ${MIN_TEAMS_TO_START - teams.length} équipe${MIN_TEAMS_TO_START - teams.length > 1 ? 's' : ''} pour pouvoir démarrer.`
                        : "Tu peux démarrer le tournoi, ou ajouter d'autres équipes."}
                    </p>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => setShowTeamFormation(true)}>
                    + Ajouter une équipe
                  </Button>
                </div>
              )
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {teams.map(team => (
                <div key={team.id} className="bg-white border border-petanque-sable-bord/60 rounded-xl p-5">
                  <h3 className="text-lg font-medium text-petanque-vert-fonce mb-3">{team.name}</h3>
                  <div className="space-y-2.5">
                    {team.equipes_joueurs?.map((ej: any, i: number) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium bg-petanque-sable text-petanque-vert-fonce">
                          {ej.joueur?.name?.charAt(0)}
                        </div>
                        <span className="text-base text-petanque-vert-fonce">{ej.joueur?.name}</span>
                      </div>
                    ))}
                  </div>
                  {tournament.status === 'preparation' && isAdmin && (
                    <button
                      onClick={() => { setEditingTeam(team); setNewTeamName(team.name) }}
                      className="mt-4 text-xs text-petanque-bois hover:text-petanque-vert-fonce font-medium"
                    >
                      Renommer →
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STATS */}
        {activeSection === 'stats' && userPlan === 'club' && (
          <AdvancedStats matches={matches} teams={teams} maxPoints={tournament.settings.maxPoints || 13} />
        )}
      </main>

      {/* Modaux (admin only) */}
      {isAdmin && showStartModal && tournament && (
        <StartTournamentModal
          tournament={tournament} teams={teams}
          onClose={() => setShowStartModal(false)}
          onStart={handleStartTournament}
          onUpdateTournament={setTournament}
          isValidPoolConfiguration={isValidPoolConfiguration}
          getValidPoolSizes={getValidPoolSizes}
          getPoolDistribution={getPoolDistribution}
        />
      )}
      {isAdmin && editingTeam && (
        <RenameTeamModal
          editingTeam={editingTeam}
          newTeamName={newTeamName}
          onNameChange={setNewTeamName}
          onClose={() => { setEditingTeam(null); setNewTeamName('') }}
          onRename={renameTeam}
        />
      )}
      {isAdmin && showTeamFormation && tournament && (
        <TeamFormationModal
          tournament={tournament}
          teams={teams}
          minTeams={MIN_TEAMS_TO_START}
          availablePlayers={availablePlayers}
          selectedPlayerIds={selectedPlayerIds}
          newTeamName={newTeamNameForCreation}
          suggestedName={suggestedTeamName}
          creatingTeam={creatingTeam}
          onClose={resetTeamFormation}
          onNameChange={setNewTeamNameForCreation}
          onTogglePlayer={togglePlayerSelection}
          onCreate={createTeamWithPlayers}
          onAutoFill={autoFillRemainingTeams}
          onFinish={() => { resetTeamFormation(); setShowStartModal(true) }}
          getPlayersPerTeam={getPlayersPerTeam}
        />
      )}
      {ConfirmModal}
    </div>
  )
}
