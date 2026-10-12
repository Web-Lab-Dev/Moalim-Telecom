/**
 * Helpers purs des transferts boutique → dealer (retours de stock / liquidité).
 *
 * Sémantique métier :
 *   Une boutique renvoie UNE ressource (stock OU liquidité) au dealer.
 *   Sens unique : le solde boutique baisse à la création, le solde dealer monte
 *   à la confirmation. Un rejet restaure le solde boutique.
 *
 * Aucune dépendance externe (testables directement). Les validations échouées
 * lancent DealerRequestError (jamais HttpsError).
 */

import { DealerRequestError } from '../errors.js'
import { DEALER_NETWORKS } from '../config/dealerProfile.js'

export const TRANSFER_TYPES = new Set(['return_stock', 'return_liquidity'])

// ── Réseau porté par l'opération : validé ∈ profil client (dealer.networks) ──
// Remplace l'ancienne constante TRANSFER_NETWORK='Orange'. Défaut préservant :
// un profil mono-réseau (TAOFIC) résout le réseau unique sans que le client ait
// à l'envoyer (comportement historique Orange). Un profil multi-réseaux exige un
// réseau explicite (aucun choix silencieux). `dealerNetworks` est injectable par
// handler pour les tests (mirror dealerRequests/closures).
export function resolveTransferNetwork(candidate, dealerNetworks = DEALER_NETWORKS) {
  const list = Array.isArray(dealerNetworks) ? dealerNetworks : [...dealerNetworks]
  if (candidate == null || candidate === '') {
    if (list.length === 1) return list[0]
    throw new DealerRequestError('INVALID_TRANSFER_NETWORK', 'Réseau requis (profil multi-réseaux).')
  }
  if (!list.includes(candidate)) {
    throw new DealerRequestError('INVALID_TRANSFER_NETWORK', 'Réseau non reconnu pour ce profil.')
  }
  return candidate
}

// ── Liquidité : une caisse unique, sans réseau ──────────────────────────────
// Le stock est détenu PAR RÉSEAU (du float chez Orange, chez Moov…). La
// liquidité est de l'argent liquide : elle n'appartient à aucun opérateur. Elle
// est donc toujours rangée dans le casier primaire du profil, et le réseau
// éventuellement transmis par le client est IGNORÉ — l'invariant est tenu par
// le serveur, jamais par le fait que l'interface cache un sélecteur.
export const LIQUIDITY_RESOURCE = 'liquidite'

export function isLiquidityResource(resource) {
  return resource === LIQUIDITY_RESOURCE
}

/** Casier de rangement d'une opération d'inventaire (stock → réseau ; liquidité → primaire). */
export function resolveInventoryNetwork(resource, candidate, dealerNetworks = DEALER_NETWORKS) {
  if (!isLiquidityResource(resource)) return resolveTransferNetwork(candidate, dealerNetworks)

  const list = Array.isArray(dealerNetworks) ? dealerNetworks : [...dealerNetworks]
  const primary = list[0]
  if (!primary) {
    throw new DealerRequestError('INVALID_TRANSFER_NETWORK', 'Profil dealer sans réseau configuré.')
  }
  return primary
}

/**
 * Liquidité totale du dealer, tous casiers confondus.
 *
 * Tolère l'héritage : des liquidités rangées sur un casier non primaire — le
 * défaut corrigé ici — restent comptées, donc retirables. C'est ce qui permet
 * de corriger le rangement sans migrer la moindre donnée de production.
 */
export function readDealerLiquidityTotal(balanceData, dealerNetworks = DEALER_NETWORKS) {
  const list = Array.isArray(dealerNetworks) ? dealerNetworks : [...dealerNetworks]
  return list.reduce(
    (sum, network) => sum + readDealerBalanceAmount(balanceData, LIQUIDITY_RESOURCE, network),
    0,
  )
}

/**
 * Répartit un débit de liquidité sur les casiers : le primaire d'abord, puis
 * les autres dans l'ordre du profil.
 *
 * Lance INSUFFICIENT_DEALER_BALANCE si le total ne couvre pas le montant —
 * AVANT toute écriture, pour que le refus ne laisse aucune trace partielle.
 *
 * @returns {Record<string, number>} nouveau montant, par casier effectivement touché
 */
export function planLiquidityDebit(balanceData, amount, dealerNetworks = DEALER_NETWORKS) {
  const list = Array.isArray(dealerNetworks) ? dealerNetworks : [...dealerNetworks]
  const updated = {}
  let remaining = amount

  for (const network of list) {
    if (remaining <= 0) break
    const available = readDealerBalanceAmount(balanceData, LIQUIDITY_RESOURCE, network)
    if (available <= 0) continue
    const taken = Math.min(available, remaining)
    updated[network] = available - taken
    remaining -= taken
  }

  if (remaining > 0) {
    throw new DealerRequestError('INSUFFICIENT_DEALER_BALANCE', 'Solde dealer insuffisant pour cette diminution.')
  }
  return updated
}

// ── Type de transfert → champ de solde ──────────────────────────────────────
export function validateTransferType(transferType) {
  if (typeof transferType !== 'string' || !TRANSFER_TYPES.has(transferType)) {
    throw new DealerRequestError('INVALID_TRANSFER_TYPE', 'Type de transfert invalide.')
  }
  return transferType
}

// Note orthographique : le champ Firestore est "liquidite" (sans accent).
export function transferBalanceField(transferType) {
  return transferType === 'return_stock' ? 'stock' : 'liquidite'
}

// ── Ressource d'inventaire dealer (approvisionnement) ────────────────────────
export const INVENTORY_RESOURCES = new Set(['stock', 'liquidite'])
export function validateInventoryResource(resource) {
  if (typeof resource !== 'string' || !INVENTORY_RESOURCES.has(resource)) {
    throw new DealerRequestError('INVALID_INVENTORY_RESOURCE', 'Ressource invalide (stock ou liquidite).')
  }
  return resource
}

// ── Montant (entier strictement positif, chiffres uniquement côté client) ────
export function validateTransferAmount(amount) {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw new DealerRequestError('INVALID_TRANSFER_AMOUNT', 'Montant invalide : entier strictement positif requis.')
  }
  return amount
}

export function validateTransferId(transferId) {
  if (!transferId || typeof transferId !== 'string' || transferId.trim() === '') {
    throw new DealerRequestError('INVALID_TRANSFER_ID', 'Identifiant de transfert requis.')
  }
  return transferId.trim()
}

// ── Partenaire (dénormalisé, sans impact financier) ──────────────────────────
// On valide juste des chaînes non vides et bornées : l'identité du partenaire
// n'affecte pas les soldes (seul l'inventaire du dealer bouge).
export function validatePartnerInput(data) {
  const str = (v, field, { max = 120, required = true } = {}) => {
    if (v == null || v === '') {
      if (required) throw new DealerRequestError('INVALID_PARTNER', `Champ partenaire manquant : ${field}.`)
      return null
    }
    if (typeof v !== 'string') throw new DealerRequestError('INVALID_PARTNER', `Champ partenaire invalide : ${field}.`)
    const t = v.trim()
    if (required && t === '') throw new DealerRequestError('INVALID_PARTNER', `Champ partenaire vide : ${field}.`)
    if (t.length > max) throw new DealerRequestError('INVALID_PARTNER', `Champ partenaire trop long : ${field}.`)
    return t
  }
  return {
    partnerId: str(data.partnerId, 'partnerId'),
    partnerNom: str(data.partnerNom, 'partnerNom'),
    partnerPrenom: str(data.partnerPrenom, 'partnerPrenom', { required: false }),
    partnerNumeroDA: str(data.partnerNumeroDA, 'partnerNumeroDA', { required: false }),
    partnerLocalite: str(data.partnerLocalite, 'partnerLocalite', { required: false }),
  }
}

// ── Opération partenaire : dépôt (−stock +liquidité) ou retrait (+stock −liquidité) ─
// Rétrocompatible : une valeur absente/vide vaut 'deposit' (comportement historique).
export const PARTNER_OPERATIONS = new Set(['deposit', 'withdrawal'])
export function validatePartnerOperation(operation) {
  const v = (operation == null || operation === '') ? 'deposit' : operation
  if (typeof v !== 'string' || !PARTNER_OPERATIONS.has(v)) {
    throw new DealerRequestError('INVALID_PARTNER', 'Opération partenaire invalide (dépôt ou retrait).')
  }
  return v
}

// ── Profil dealer (actif, role dealer) ───────────────────────────────────────
export function validateDealerProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new DealerRequestError('PROFILE_NOT_FOUND', 'Profil utilisateur introuvable.')
  }
  if (!profile.active) {
    throw new DealerRequestError('PROFILE_INACTIVE', 'Votre compte est désactivé.')
  }
  if (profile.role !== 'dealer') {
    throw new DealerRequestError('ROLE_FORBIDDEN', 'Action réservée aux dealers.')
  }
  return true
}

// ── Lecture d'un champ de solde (stock|liquidite) : entier sûr >= 0 ──────────
export function readBalanceAmount(balanceData, field, network = 'Orange') {
  if (!balanceData || typeof balanceData !== 'object') {
    throw new DealerRequestError('BALANCE_NOT_FOUND', 'Document de soldes introuvable ou invalide.')
  }
  const balances = balanceData.balances
  if (!balances || typeof balances !== 'object') {
    throw new DealerRequestError('INVALID_BALANCE_DATA', 'Structure balances manquante.')
  }
  const networkBalance = balances[network]
  if (!networkBalance || typeof networkBalance !== 'object') {
    throw new DealerRequestError('INVALID_BALANCE_DATA', `Solde ${network} manquant.`)
  }
  const value = networkBalance[field]
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new DealerRequestError('INVALID_BALANCE_DATA', `Solde ${network}.${field} invalide : entier sûr non-négatif requis.`)
  }
  return value
}

// ── Solde dealer courant pour un champ : 0 si le document/solde n'existe pas ──
// À la différence des boutiques, le solde dealer peut ne pas encore exister
// (premier retour) → on part de 0. Toute valeur présente doit rester valide.
export function readDealerBalanceAmount(balanceData, field, network = 'Orange') {
  if (balanceData === undefined || balanceData === null) return 0
  if (typeof balanceData !== 'object') {
    throw new DealerRequestError('INVALID_BALANCE_DATA', 'Solde dealer invalide.')
  }
  const networkBalance = balanceData?.balances?.[network]
  if (networkBalance === undefined || networkBalance === null) return 0
  if (typeof networkBalance !== 'object') {
    throw new DealerRequestError('INVALID_BALANCE_DATA', `Solde dealer ${network} invalide.`)
  }
  const value = networkBalance[field]
  if (value === undefined || value === null) return 0
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(value) || value < 0) {
    throw new DealerRequestError('INVALID_BALANCE_DATA', `Solde dealer ${network}.${field} invalide.`)
  }
  return value
}

// ── Résolution du dealer unique (compte role==='dealer' actif) ───────────────
// Règle métier : il ne peut exister qu'UN SEUL dealer actif dans tout le système.
// On lit jusqu'à 2 dealers pour détecter une violation d'invariant plutôt que de
// choisir arbitrairement le premier (limit(1) masquerait le problème).
//   size === 0 → DEALER_NOT_FOUND
//   size  >  1 → MULTIPLE_DEALERS_ACTIVE (invariant violé, aucune opération)
//   size === 1 → dealer résolu
// Deux égalités sans orderBy → aucune index composite requise.
export async function resolveSingleDealer(db) {
  const snap = await db
    .collection('users')
    .where('role', '==', 'dealer')
    .where('active', '==', true)
    .limit(2)
    .get()
  if (snap.empty) {
    throw new DealerRequestError('DEALER_NOT_FOUND', 'Aucun dealer actif disponible.')
  }
  if (snap.size > 1) {
    throw new DealerRequestError(
      'MULTIPLE_DEALERS_ACTIVE',
      'Plusieurs dealers actifs détectés : configuration invalide. Un seul dealer actif est autorisé.'
    )
  }
  const doc = snap.docs[0]
  const data = doc.data()
  return { uid: doc.id, name: data.name ?? null, email: data.email ?? null }
}
