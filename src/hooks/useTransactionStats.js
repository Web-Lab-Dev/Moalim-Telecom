import { useState, useMemo, useCallback } from 'react'
import { getStorageKey } from '../config/clientIsolation'
import {
  aggregateTransactionStats,
  resolvePeriodRange,
  normalizePeriod,
} from '../utils/transactionStats.js'

/**
 * useTransactionStats — statistiques du tableau de bord sur une période choisie.
 *
 * La période est mémorisée PAR POSTE (localStorage, clé isolée par client) :
 * un gérant qui travaille au mois ne veut pas repasser au jour à chaque visite.
 *
 * Les bornes sont recalculées à chaque changement de transactions, et pas une
 * fois pour toutes : une session ouverte à cheval sur minuit bascule donc
 * d'elle-même sur la nouvelle journée.
 */

const CLE_PERIODE = getStorageKey('dashboard_period')

function lirePeriodeMemorisee() {
  if (typeof window === 'undefined') return normalizePeriod(null)
  try {
    return normalizePeriod(window.localStorage.getItem(CLE_PERIODE))
  } catch {
    // Stockage indisponible (navigation privée, quota) : la période par défaut
    // suffit, ce réglage n'est qu'un confort.
    return normalizePeriod(null)
  }
}

export function useTransactionStats(transactions) {
  const [period, setPeriodState] = useState(lirePeriodeMemorisee)
  const [customRange, setCustomRange] = useState({ from: '', to: '' })

  const setPeriod = useCallback((valeur) => {
    const periode = normalizePeriod(valeur)
    setPeriodState(periode)
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(CLE_PERIODE, periode)
    } catch {
      // Mémorisation impossible : la période reste active pour cette session.
    }
  }, [])

  const { stats, range } = useMemo(() => {
    const bornes = resolvePeriodRange(period, new Date(), customRange)
    return {
      range: bornes,
      stats: aggregateTransactionStats(transactions, bornes),
    }
  }, [transactions, period, customRange])

  return { period, setPeriod, customRange, setCustomRange, range, stats }
}
