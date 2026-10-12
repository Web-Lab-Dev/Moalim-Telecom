/**
 * TC-093 — Statistiques de transactions : comptes et montants par type et par réseau.
 *
 * Remplace le comptage de CLIENTS du tableau de bord boutique par un comptage
 * d'ARGENT : combien de dépôts, combien de retraits, pour quels montants, et
 * sur quel réseau — sur une période par défaut quotidienne, élargissable.
 *
 * Règles protégées :
 *   - une transaction « Annulée » ne compte ni en nombre ni en montant ;
 *   - une date illisible n'écarte pas silencieusement toute l'agrégation ;
 *   - un réseau du profil sans opération reste présent à zéro (une absence est
 *     une information, la masquer la cacherait) ;
 *   - les périodes sont calendaires : jour en cours, semaine depuis lundi, mois
 *     depuis le 1er.
 *
 * PUR (aucune I/O, aucun DOM) → exécutable sans jsdom.
 * Exécution : npx vitest run --config vitest.config.js --environment=node tests/unit/tc-093-*.test.js
 */

import { describe, it, expect } from 'vitest'
import { aggregateTransactionStats, resolvePeriodRange, PERIODS, normalizePeriod } from '../../src/utils/transactionStats'

const RESEAUX = ['Orange', 'Moov', 'Telecel']
// Types injectes explicitement : le test ne doit pas dependre du profil deploye.
const TYPES = ['Dépôt', 'Retrait', 'Crédit']

// 12 octobre 2026 est un lundi — choisi pour que « jour » et « semaine »
// commencent au même instant et que le test de semaine reste lisible.
const LUNDI_14H = new Date(2026, 9, 12, 14, 0, 0)

const t = (over = {}) => ({
  id: Math.random().toString(36).slice(2),
  date: '12/10/2026 10:00',
  montant: 1000,
  type: 'Dépôt',
  statut: 'Validée',
  reseau: 'Orange',
  ...over,
})

const jour = () => resolvePeriodRange('jour', LUNDI_14H)
const opts = () => ({ ...jour(), networks: RESEAUX, types: TYPES })

describe('TC-093 §A — comptes et montants par type', () => {
  it('additionne le nombre et le montant de chaque type', () => {
    const stats = aggregateTransactionStats(
      [
        t({ type: 'Dépôt', montant: 50000 }),
        t({ type: 'Dépôt', montant: 25000 }),
        t({ type: 'Retrait', montant: 10000 }),
      ],
      opts(),
    )

    expect(stats.byType['Dépôt']).toEqual({ count: 2, amount: 75000 })
    expect(stats.byType['Retrait']).toEqual({ count: 1, amount: 10000 })
    expect(stats.total).toEqual({ count: 3, amount: 85000 })
  })

  it('un type sans opération reste présent à zéro', () => {
    const stats = aggregateTransactionStats([t({ type: 'Dépôt' })], opts())
    expect(stats.byType['Retrait']).toEqual({ count: 0, amount: 0 })
    expect(stats.byType['Crédit']).toEqual({ count: 0, amount: 0 })
  })

  it('une transaction annulée ne compte ni en nombre ni en montant', () => {
    const stats = aggregateTransactionStats(
      [t({ montant: 50000 }), t({ montant: 99000, statut: 'Annulée' })],
      opts(),
    )
    expect(stats.total).toEqual({ count: 1, amount: 50000 })
  })

  it('une transaction en attente compte, comme partout ailleurs dans l\'application', () => {
    const stats = aggregateTransactionStats(
      [t({ montant: 40000, statut: 'En attente' })],
      opts(),
    )
    expect(stats.total).toEqual({ count: 1, amount: 40000 })
  })
})

describe('TC-093 §B — ventilation par réseau', () => {
  it('ventile par réseau, dans l\'ordre du profil', () => {
    const stats = aggregateTransactionStats(
      [
        t({ reseau: 'Orange', type: 'Dépôt', montant: 50000 }),
        t({ reseau: 'Moov', type: 'Retrait', montant: 20000 }),
        t({ reseau: 'Moov', type: 'Retrait', montant: 5000 }),
      ],
      opts(),
    )

    expect(stats.byNetwork.map(n => n.network)).toEqual(['Orange', 'Moov', 'Telecel'])

    const moov = stats.byNetwork.find(n => n.network === 'Moov')
    expect(moov.byType['Retrait']).toEqual({ count: 2, amount: 25000 })
    expect(moov.total).toEqual({ count: 2, amount: 25000 })
  })

  it('un réseau du profil sans opération reste présent à zéro', () => {
    const stats = aggregateTransactionStats([t({ reseau: 'Orange' })], opts())
    const telecel = stats.byNetwork.find(n => n.network === 'Telecel')
    expect(telecel.total).toEqual({ count: 0, amount: 0 })
  })

  it('une transaction sur un réseau hors profil ne casse pas la ventilation', () => {
    const stats = aggregateTransactionStats(
      [t({ reseau: 'Orange', montant: 1000 }), t({ reseau: 'Coris', montant: 7000 })],
      opts(),
    )
    // Comptée dans le total — c'est de l'argent réel — mais sans colonne dédiée.
    expect(stats.total).toEqual({ count: 2, amount: 8000 })
    expect(stats.byNetwork).toHaveLength(3)
  })
})

describe('TC-093 §C — bornes de période', () => {
  it('écarte une transaction hors période', () => {
    const stats = aggregateTransactionStats(
      [t({ date: '11/10/2026 23:59', montant: 90000 }), t({ date: '12/10/2026 00:01', montant: 1000 })],
      opts(),
    )
    expect(stats.total).toEqual({ count: 1, amount: 1000 })
  })

  it('retient une transaction de fin de journée', () => {
    const stats = aggregateTransactionStats(
      [t({ date: '12/10/2026 23:30', montant: 3000 })],
      opts(),
    )
    expect(stats.total).toEqual({ count: 1, amount: 3000 })
  })

  it('ignore une date illisible sans perdre le reste', () => {
    const stats = aggregateTransactionStats(
      [t({ date: 'pas une date', montant: 90000 }), t({ montant: 2000 })],
      opts(),
    )
    expect(stats.total).toEqual({ count: 1, amount: 2000 })
  })

  it('un montant non numérique compte comme opération, pour zéro franc', () => {
    const stats = aggregateTransactionStats([t({ montant: undefined })], opts())
    expect(stats.total).toEqual({ count: 1, amount: 0 })
  })
})

describe('TC-093 §D — résolution des périodes', () => {
  it('jour : du début à la fin de la journée en cours', () => {
    const { from, to } = resolvePeriodRange('jour', LUNDI_14H)
    expect(from).toEqual(new Date(2026, 9, 12, 0, 0, 0, 0))
    expect(to).toEqual(new Date(2026, 9, 12, 23, 59, 59, 999))
  })

  it('semaine : depuis le lundi de la semaine en cours', () => {
    const mercredi = new Date(2026, 9, 14, 9, 0, 0)
    const { from, to } = resolvePeriodRange('semaine', mercredi)
    expect(from).toEqual(new Date(2026, 9, 12, 0, 0, 0, 0)) // lundi
    expect(to).toEqual(new Date(2026, 9, 14, 23, 59, 59, 999))
  })

  it('semaine : un dimanche reste rattaché au lundi qui précède', () => {
    const dimanche = new Date(2026, 9, 18, 20, 0, 0)
    const { from } = resolvePeriodRange('semaine', dimanche)
    expect(from).toEqual(new Date(2026, 9, 12, 0, 0, 0, 0))
  })

  it('mois : depuis le 1er du mois en cours', () => {
    const { from, to } = resolvePeriodRange('mois', LUNDI_14H)
    expect(from).toEqual(new Date(2026, 9, 1, 0, 0, 0, 0))
    expect(to).toEqual(new Date(2026, 9, 12, 23, 59, 59, 999))
  })

  it('période inconnue : repli sur le jour', () => {
    expect(resolvePeriodRange('n\'importe quoi', LUNDI_14H)).toEqual(resolvePeriodRange('jour', LUNDI_14H))
  })
})

describe('TC-093 §E — liste des périodes et période personnalisée', () => {
  it('les périodes proposées vont du plus étroit au plus large', () => {
    expect(PERIODS.map(p => p.value)).toEqual(['jour', 'semaine', 'mois', 'personnalise'])
  })

  it('normalise une période inconnue vers le jour', () => {
    expect(normalizePeriod('jour')).toBe('jour')
    expect(normalizePeriod('mois')).toBe('mois')
    expect(normalizePeriod('trimestre')).toBe('jour')
    expect(normalizePeriod(null)).toBe('jour')
  })

  it('période personnalisée : bornes issues des deux dates saisies', () => {
    const { from, to } = resolvePeriodRange('personnalise', LUNDI_14H, { from: '2026-09-28', to: '2026-10-02' })
    expect(from).toEqual(new Date(2026, 8, 28, 0, 0, 0, 0))
    expect(to).toEqual(new Date(2026, 9, 2, 23, 59, 59, 999))
  })

  it('période personnalisée incomplète : repli sur le jour, jamais sur du vide', () => {
    expect(resolvePeriodRange('personnalise', LUNDI_14H, { from: '2026-09-28' }))
      .toEqual(resolvePeriodRange('jour', LUNDI_14H))
    expect(resolvePeriodRange('personnalise', LUNDI_14H, null))
      .toEqual(resolvePeriodRange('jour', LUNDI_14H))
  })

  it('période personnalisée à l\'envers : les bornes sont remises dans l\'ordre', () => {
    const inverse = resolvePeriodRange('personnalise', LUNDI_14H, { from: '2026-10-02', to: '2026-09-28' })
    const correct = resolvePeriodRange('personnalise', LUNDI_14H, { from: '2026-09-28', to: '2026-10-02' })
    expect(inverse).toEqual(correct)
  })
})
