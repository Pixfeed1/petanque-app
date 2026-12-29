/**
 * Bug — classement final / podium d'un tournoi à phase finale.
 *
 * Avant : le classement final était trié par points cumulés (poule + bracket), si bien qu'un
 * demi-finaliste avec beaucoup de points pouvait passer DEVANT le finaliste (ex. « Équipe 5 »
 * éliminée en demie classée 2e). computeFinalRanking doit classer par PLACE dans le bracket :
 *   1er = vainqueur finale, 2e = perdant finale, 3e/4e = petite finale (ou perdants de demie),
 *   puis quarts/huitièmes, puis équipes sorties en poule.
 */

import { describe, it, expect } from 'vitest'
import { computeFinalRanking } from '../stats.service'
import type { Match } from '@/lib/types'

let mid = 0
function match(
  type: Match['type'],
  aId: string,
  bId: string | null,
  scoreA: number | null,
  scoreB: number | null,
  poule: string | null = null
): Match {
  mid++
  return {
    id: `m${mid}`,
    tournoi_id: 't1',
    equipe_a_id: aId,
    equipe_b_id: bId,
    equipe_a: { id: aId, name: aId, joueur_ids: [], tournoi_id: 't1' } as any,
    equipe_b: bId ? ({ id: bId, name: bId, joueur_ids: [], tournoi_id: 't1' } as any) : null,
    score_a: scoreA,
    score_b: scoreB,
    status: scoreA !== null && scoreB !== null ? 'termine' : 'a_jouer',
    tour: 1,
    terrain: null,
    type,
    poule,
    round: null,
    manches_json: null,
    started_at: null,
    ended_at: null,
    validated_at: null,
    played_at: null,
    proposed_by: null,
    proposed_at: null,
    winner_id: null,
    created_at: '2024-01-01',
    updated_at: '2024-01-01'
  }
}

const teams = ['A', 'B', 'C', 'D', 'E'].map(id => ({ id, name: id }))

describe('computeFinalRanking — tournoi à phase finale', () => {
  it('classe par place dans le bracket : le perdant de demie ne passe PAS devant le finaliste', () => {
    const matches: Match[] = [
      // Poules — E gagne tout en poule (gros total de points), mais ne se qualifie pas loin
      match('poule', 'E', 'A', 13, 0, 'A'),
      match('poule', 'E', 'B', 13, 0, 'A'),
      match('poule', 'E', 'C', 13, 0, 'A'),
      match('poule', 'A', 'B', 13, 11, 'A'),
      // Bracket : A et B en finale, C éliminé en demie
      match('demi', 'A', 'C', 13, 12),     // C perd la demie (mais beaucoup de points)
      match('demi', 'B', 'D', 13, 2),      // D perd la demie
      match('petite_finale', 'C', 'D', 13, 7), // C gagne la petite finale -> 3e
      match('finale', 'A', 'B', 13, 10)    // A champion, B finaliste
    ]

    const ranking = computeFinalRanking(teams, matches)
    expect(ranking.map(r => r.id)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(ranking[0].position).toBe(1)
    // B (finaliste) est 2e, surtout PAS C ni E malgré leurs points
    expect(ranking[1].id).toBe('B')
    expect(ranking[1].eliminatedIn).toBe('finale')
    expect(ranking[0].eliminatedIn).toBeNull()
  })

  it('sans petite finale, le 3e/4e = perdants de demie départagés par leurs stats de poule', () => {
    const matches: Match[] = [
      // Poules : C a un meilleur bilan de poule que D
      match('poule', 'C', 'E', 13, 4, 'A'),
      match('poule', 'D', 'E', 13, 11, 'A'),
      // Bracket sans petite finale
      match('demi', 'A', 'C', 13, 9),
      match('demi', 'B', 'D', 13, 6),
      match('finale', 'A', 'B', 13, 8)
    ]

    const ranking = computeFinalRanking(teams, matches)
    // A, B par la finale ; puis C avant D (meilleure différence de poule) ; E dernier
    expect(ranking.map(r => r.id)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(ranking[2].eliminatedIn).toBe('demi')
    expect(ranking[3].eliminatedIn).toBe('demi')
  })

  it('place les perdants de quart après les perdants de demie', () => {
    const matches: Match[] = [
      // 8 équipes, quarts -> demies -> finale
      match('quart', 'A', 'W', 13, 5),
      match('quart', 'B', 'X', 13, 5),
      match('quart', 'C', 'Y', 13, 5),
      match('quart', 'D', 'Z', 13, 5),
      match('demi', 'A', 'C', 13, 7),
      match('demi', 'B', 'D', 13, 7),
      match('finale', 'A', 'B', 13, 9)
    ]
    const teams8 = ['A', 'B', 'C', 'D', 'W', 'X', 'Y', 'Z'].map(id => ({ id, name: id }))
    const ranking = computeFinalRanking(teams8, matches)

    expect(ranking[0].id).toBe('A') // champion
    expect(ranking[1].id).toBe('B') // finaliste
    // 3e et 4e = perdants de demie (C, D)
    expect(new Set([ranking[2].id, ranking[3].id])).toEqual(new Set(['C', 'D']))
    expect(ranking[2].eliminatedIn).toBe('demi')
    // perdants de quart (W,X,Y,Z) ensuite
    expect(ranking.slice(4).map(r => r.eliminatedIn)).toEqual(['quart', 'quart', 'quart', 'quart'])
  })

  it('sans phase finale (que des poules), classement de poule pur (FIPJP)', () => {
    const matches: Match[] = [
      match('poule', 'A', 'B', 13, 2, 'A'),
      match('poule', 'A', 'C', 13, 5, 'A'),
      match('poule', 'B', 'C', 13, 7, 'A')
    ]
    const teams3 = ['A', 'B', 'C'].map(id => ({ id, name: id }))
    const ranking = computeFinalRanking(teams3, matches)
    expect(ranking.map(r => r.id)).toEqual(['A', 'B', 'C'])
    expect(ranking.every(r => r.eliminatedIn === 'poule')).toBe(true)
  })

  it('les stats du bracket ne polluent pas le bilan de poule (poule = type poule seulement)', () => {
    const matches: Match[] = [
      match('poule', 'A', 'B', 13, 10, 'A'),
      match('finale', 'A', 'B', 13, 0)
    ]
    const teams2 = ['A', 'B'].map(id => ({ id, name: id }))
    const ranking = computeFinalRanking(teams2, matches)
    // A champion par la finale
    expect(ranking[0].id).toBe('A')
    // Le bilan affiché est complet (poule + finale) : A a 2 victoires
    expect(ranking[0].victories).toBe(2)
  })
})

// ─── Cas apparus depuis : élimination directe, exempts, double élimination ───
import {
  buildInitialRows,
  computeTargetState,
  thirdPlaceTeamId,
  type DEStoredRow,
} from '../doubleEliminationIntegration'
import { isBracketMatch } from '../stats.service'

describe('computeFinalRanking — élimination directe (sans poules)', () => {
  // 5 équipes : A, B, C exemptées (bye), D-E jouent le quart ; puis demies et finale.
  const t5 = ['A', 'B', 'C', 'D', 'E'].map(id => ({ id, name: id }))
  const bye = (id: string) => ({ ...match('bye', id, null, 13, 0), status: 'termine' as const })
  const matches: Match[] = [
    bye('A'), bye('B'), bye('C'),
    match('quart', 'D', 'E', 13, 4),        // E sort en quart
    match('demi', 'A', 'D', 13, 10),        // D sort en demi (perd de peu)
    match('demi', 'B', 'C', 2, 13),         // B sort en demi (lourde défaite)
    match('finale', 'A', 'C', 9, 13),       // C championne, A finaliste
  ]

  it('podium et suite suivent le tableau, les exempts ne comptent pas comme des matchs', () => {
    const r = computeFinalRanking(t5, matches)
    expect(r.map(x => x.id)).toEqual(['C', 'A', 'D', 'B', 'E'])
    expect(r.map(x => x.eliminatedIn)).toEqual([null, 'finale', 'demi', 'demi', 'quart'])
    // A : 2 matchs joués (demi + finale), le bye ne compte pas
    expect(r.find(x => x.id === 'A')!.played).toBe(2)
  })

  it('sans poules, les perdants d\'un même tour sont départagés par leurs matchs joués', () => {
    const r = computeFinalRanking(t5, matches)
    // D a perdu 10-13 (diff -3), B a perdu 2-13 (diff -11) : D devant B
    expect(r.findIndex(x => x.id === 'D')).toBeLessThan(r.findIndex(x => x.id === 'B'))
  })
})

describe('computeFinalRanking — mêlée en parties avec exempts', () => {
  it('l\'exempt compte comme une victoire 13-7 (règle A+2), pas comme un match de tableau', () => {
    const t3 = ['A', 'B', 'C'].map(id => ({ id, name: id }))
    const exempt = (id: string) => ({ ...match('exempt' as any, id, null, 13, 7), status: 'termine' as const })
    const matches: Match[] = [
      match('poule', 'A', 'B', 13, 5), exempt('C'),
      match('poule', 'B', 'C', 13, 11), exempt('A'),
    ]
    const r = computeFinalRanking(t3, matches)
    expect(r[0].id).toBe('A') // 2 victoires (dont exempt)
    expect(r.every(x => x.eliminatedIn === 'poule')).toBe(true)
  })
})

describe('computeFinalRanking — double élimination', () => {
  const seedNum = (id: string) => parseInt(id.slice(1), 10)
  function playDE(ids: string[]): DEStoredRow[] {
    const rows: DEStoredRow[] = buildInitialRows(ids).map(r => ({
      type: r.type, equipe_a_id: r.equipe_a_id, equipe_b_id: r.equipe_b_id, status: r.status, winner_id: r.winner_id,
    }))
    let guard = 0
    while (rows.some(r => r.status === 'a_jouer') && guard++ < 1000) {
      const next = rows.find(r => r.status === 'a_jouer')!
      next.winner_id = seedNum(next.equipe_a_id!) < seedNum(next.equipe_b_id!) ? next.equipe_a_id! : next.equipe_b_id!
      next.status = 'termine'
      const byType = new Map(rows.map(r => [r.type, r]))
      for (const m of computeTargetState(rows)) {
        const cur = byType.get(m.type)!
        cur.equipe_a_id = m.equipeAId; cur.equipe_b_id = m.equipeBId; cur.status = m.status; cur.winner_id = m.winnerId
      }
    }
    return rows
  }

  it('1er/2e = grande finale, 3e = perdant de la finale des repêchages', () => {
    const ids = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']
    const rows = playDE(ids)
    const matches: Match[] = rows.map(r => {
      const m = match(r.type as any, r.equipe_a_id || 'x', r.equipe_b_id, null, null)
      const aWins = r.winner_id === r.equipe_a_id
      return { ...m, status: r.status as any, winner_id: r.winner_id, score_a: aWins ? 13 : 5, score_b: aWins ? 5 : 13 }
    })
    const gf = rows.find(r => r.type === 'de:GF')!
    const r = computeFinalRanking(ids.map(id => ({ id, name: id })), matches)
    expect(r[0].id).toBe(gf.winner_id)
    expect(r[1].id).toBe(gf.winner_id === gf.equipe_a_id ? gf.equipe_b_id : gf.equipe_a_id)
    expect(r[2].id).toBe(thirdPlaceTeamId(rows))
    expect(r).toHaveLength(8)
  })
})

describe('isBracketMatch', () => {
  it('reconnaît les matchs de tableau, pas les poules ni les exempts', () => {
    for (const t of ['huitieme', 'quart', 'demi', 'finale', 'petite_finale', 'bye', 'de:W1-1', 'de:GF']) {
      expect(isBracketMatch({ type: t as any })).toBe(true)
    }
    for (const t of ['poule', 'exempt']) expect(isBracketMatch({ type: t as any })).toBe(false)
  })
})
