/**
 * dealerInventory.js — façonnage (pur) de l'inventaire dealer pour l'affichage.
 *
 * Le document `dealerBalances/{uid}` stocke l'inventaire par réseau :
 *   { balances: { <Réseau>: { stock, liquidite }, … } }
 *
 * Ce helper transforme ces données brutes en une forme prête pour l'UI :
 *   - `byNetwork` : { <Réseau>: { stock, liquidite } } pour CHAQUE réseau du profil
 *     (0 si absent) → alimente les cartes Stock par réseau (multi-réseaux) ;
 *   - `stock` / `liquidite` : réseau PRIMAIRE (networks[0]) → rétro-compatibilité
 *     de la vue mono-réseau (aucun changement pour TAOFIC → Orange) ;
 *   - `totalLiquidite` : somme des liquidités de tous les réseaux → carte
 *     « Liquidité » globale de la vue multi-réseaux (calquée sur la boutique).
 *
 * PUR (aucune I/O) → testable directement (tc-086).
 */

import { DEALER_NETWORKS, IS_DEALER_MULTI_NETWORK } from '../constants/dealerConstants'

/**
 * Le choix d'un réseau n'a de sens que pour le STOCK : du float est détenu chez
 * un opérateur. La liquidité est une caisse unique, elle n'appartient à aucun
 * réseau — lui demander « Orange ou Moov ? » est une question sans réponse.
 *
 * Règle d'affichage ET de payload : le réseau n'est transmis que lorsqu'il était
 * choisissable. La contrainte réelle est tenue côté serveur (TC-090) ; ceci
 * évite simplement de poser la question.
 *
 * @param {'stock'|'liquidite'} resource
 * @param {boolean} [isMultiNetwork] - profil dealer multi-réseaux
 */
export function showsNetworkSelector(resource, isMultiNetwork = IS_DEALER_MULTI_NETWORK) {
  return Boolean(isMultiNetwork) && resource === 'stock'
}

// Reproduit le comportement d'affichage historique (`Number(x) || 0`) : tout
// nombre FINI est conservé tel quel — y compris un négatif, qui signale une
// anomalie d'inventaire à NE PAS masquer côté admin (piste d'audit visuelle) ;
// NaN / ±Infinity / non-numérique → 0.
function safeAmount(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * @param {object|null|undefined} balancesData - données brutes du doc dealerBalances
 * @param {string[]} networks - réseaux du profil (défaut : profil actif)
 * @returns {{ byNetwork: Record<string,{stock:number,liquidite:number}>,
 *            stock:number, liquidite:number, totalLiquidite:number }}
 */
export function shapeDealerInventory(balancesData, networks = DEALER_NETWORKS) {
  const balances = (balancesData && typeof balancesData === 'object' && balancesData.balances) || {}
  const byNetwork = {}
  for (const net of networks) {
    const b = (balances[net] && typeof balances[net] === 'object') ? balances[net] : {}
    byNetwork[net] = { stock: safeAmount(b.stock), liquidite: safeAmount(b.liquidite) }
  }
  const primary = networks[0]
  const totalLiquidite = networks.reduce((sum, net) => sum + byNetwork[net].liquidite, 0)
  return {
    byNetwork,
    // Réseau primaire : préserve la vue mono à l'identique.
    stock: byNetwork[primary].stock,
    liquidite: byNetwork[primary].liquidite,
    totalLiquidite,
  }
}

/** Inventaire vide (tous réseaux à 0) — état initial avant la 1re lecture. */
export function emptyDealerInventory(networks = DEALER_NETWORKS) {
  return shapeDealerInventory(null, networks)
}
