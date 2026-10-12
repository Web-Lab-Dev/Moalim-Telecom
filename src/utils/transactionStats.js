/**
 * transactionStats.js — agrégation (pure) des transactions pour le tableau de bord.
 * ─────────────────────────────────────────────────────────────────────────────
 * Le tableau de bord boutique comptait des CLIENTS (total, ce mois, aujourd'hui).
 * Il compte désormais de l'ARGENT : combien de dépôts et de retraits, pour quels
 * montants, et sur quel réseau — sur une période par défaut quotidienne.
 *
 * Deux décisions explicites :
 *   - une transaction « Annulée » est exclue, une « En attente » est comptée.
 *     C'est la règle déjà appliquée par useTodayTransactions : une opération non
 *     terminée a bel et bien bougé le stock, elle existe.
 *   - les périodes sont CALENDAIRES (jour en cours, semaine depuis lundi, mois
 *     depuis le 1er) et non glissantes : « cette semaine » doit vouloir dire la
 *     même chose pour le gérant et pour son responsable.
 *
 * PUR (aucune I/O, aucun DOM) → testable directement (tc-093).
 */

import { parsefrenchDate } from './helpers.js'
import { NETWORK_OPTIONS, TRANSACTION_TYPES } from './constants.js'

/** Types du profil client actif, sous forme de libellés ('Dépôt', 'Retrait'…). */
const DEFAULT_TYPES = TRANSACTION_TYPES.map(({ value }) => value)

/** Statut qui retire une transaction des comptes (cf. useTodayTransactions). */
const STATUT_EXCLU = 'Annulée'

/**
 * Périodes proposées, du plus étroit au plus large. L'ordre est celui des
 * boutons : on élargit vers la droite.
 */
export const PERIODS = Object.freeze([
  { value: 'jour',         label: "Aujourd'hui" },
  { value: 'semaine',      label: 'Cette semaine' },
  { value: 'mois',         label: 'Ce mois' },
  { value: 'personnalise', label: 'Période choisie' },
])

const PERIOD_PAR_DEFAUT = 'jour'

/** Ramène toute valeur inattendue (stockage corrompu, ancien réglage) sur le jour. */
export function normalizePeriod(value) {
  return PERIODS.some(({ value: v }) => v === value) ? value : PERIOD_PAR_DEFAUT
}

/** 'AAAA-MM-JJ' (valeur d'un <input type="date">) → Date locale, ou null. */
function parseDateInput(value) {
  if (typeof value !== 'string') return null
  const [annee, mois, jour] = value.split('-').map((part) => parseInt(part, 10))
  if (!Number.isInteger(annee) || !Number.isInteger(mois) || !Number.isInteger(jour)) return null
  const date = new Date(annee, mois - 1, jour)
  return Number.isNaN(date.getTime()) ? null : date
}

const debutDeJournee = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
const finDeJournee   = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)

const emptyBucket = () => ({ count: 0, amount: 0 })

const emptyByType = (types) => Object.fromEntries(types.map((type) => [type, emptyBucket()]))

/**
 * Bornes calendaires d'une période.
 *
 * @param {'jour'|'semaine'|'mois'|'personnalise'} period - toute autre valeur retombe sur 'jour'
 * @param {Date} [now] - instant de référence (injectable pour les tests)
 * @param {{from?: string, to?: string}|null} [custom] - dates 'AAAA-MM-JJ' si 'personnalise'
 * @returns {{ from: Date, to: Date }} bornes incluses
 */
export function resolvePeriodRange(period, now = new Date(), custom = null) {
  if (period === 'personnalise') {
    const debut = parseDateInput(custom?.from)
    const fin = parseDateInput(custom?.to)
    // Une saisie incomplète ne doit jamais produire une fenêtre vide ni infinie :
    // tant que les deux bornes ne sont pas posées, on affiche la journée.
    if (!debut || !fin) return resolvePeriodRange(PERIOD_PAR_DEFAUT, now)
    // Bornes saisies à l'envers : on les remet dans l'ordre plutôt que de
    // renvoyer zéro opération, ce que l'utilisateur lirait comme « aucune vente ».
    const [plusTot, plusTard] = debut <= fin ? [debut, fin] : [fin, debut]
    return { from: debutDeJournee(plusTot), to: finDeJournee(plusTard) }
  }

  const annee = now.getFullYear()
  const mois = now.getMonth()
  const jour = now.getDate()

  // La borne haute est toujours la fin de la journée en cours : une opération
  // saisie à 23 h 30 appartient à la journée, pas à la suivante.
  const to = new Date(annee, mois, jour, 23, 59, 59, 999)

  let from
  switch (period) {
    case 'semaine': {
      // Semaine française : lundi → dimanche. getDay() rend 0 pour dimanche,
      // d'où le décalage de 6 avant le modulo.
      const reculJusquAuLundi = (now.getDay() + 6) % 7
      from = new Date(annee, mois, jour - reculJusquAuLundi, 0, 0, 0, 0)
      break
    }
    case 'mois':
      from = new Date(annee, mois, 1, 0, 0, 0, 0)
      break
    case 'jour':
    default:
      from = new Date(annee, mois, jour, 0, 0, 0, 0)
  }

  return { from, to }
}

/**
 * Compte et additionne les transactions d'une période, par type et par réseau.
 *
 * Les réseaux et les types sont injectables : par défaut ceux du profil client
 * actif, explicites dans les tests pour qu'ils ne dépendent pas du client déployé.
 *
 * @param {Array<object>} transactions - { date, montant, type, statut, reseau }
 * @param {{ from?: Date, to?: Date, networks?: string[], types?: string[] }} options
 * @returns {{
 *   total: {count:number, amount:number},
 *   byType: Record<string, {count:number, amount:number}>,
 *   byNetwork: Array<{ network:string, total:{count:number,amount:number},
 *                      byType: Record<string,{count:number,amount:number}> }>
 * }}
 */
export function aggregateTransactionStats(transactions, options = {}) {
  const {
    from,
    to,
    networks = NETWORK_OPTIONS,
    types = DEFAULT_TYPES,
  } = options

  const total = emptyBucket()
  const byType = emptyByType(types)
  // Tableau (et non objet) : l'ordre d'affichage est celui du profil, et une
  // absence doit rester visible — un réseau sans opération figure à zéro.
  const byNetwork = networks.map((network) => ({
    network,
    total: emptyBucket(),
    byType: emptyByType(types),
  }))
  const parReseau = new Map(byNetwork.map((entree) => [entree.network, entree]))

  for (const transaction of transactions ?? []) {
    if (transaction?.statut === STATUT_EXCLU) continue

    const date = parsefrenchDate(transaction?.date)
    if (!date) continue
    if (from && date < from) continue
    if (to && date > to) continue

    // Un montant illisible ne fait pas disparaître l'opération : elle a eu lieu,
    // elle compte pour une, à zéro franc. L'anomalie reste visible dans l'écart
    // entre le nombre d'opérations et le montant.
    const brut = Number(transaction?.montant)
    const montant = Number.isFinite(brut) ? brut : 0

    total.count += 1
    total.amount += montant

    const seauType = byType[transaction?.type]
    if (seauType) {
      seauType.count += 1
      seauType.amount += montant
    }

    // Un réseau hors profil (héritage, profil restreint après coup) compte dans
    // le total — c'est de l'argent réel — mais n'invente pas de colonne.
    const seauReseau = parReseau.get(transaction?.reseau)
    if (seauReseau) {
      seauReseau.total.count += 1
      seauReseau.total.amount += montant
      const seauReseauType = seauReseau.byType[transaction?.type]
      if (seauReseauType) {
        seauReseauType.count += 1
        seauReseauType.amount += montant
      }
    }
  }

  return { total, byType, byNetwork }
}
