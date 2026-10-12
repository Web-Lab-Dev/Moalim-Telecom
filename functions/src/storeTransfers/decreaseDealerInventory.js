/**
 * Handler de diminution de l'inventaire dealer.
 *
 * Sémantique :
 *   Le dealer retire une quantité (stock OU liquidité) de son inventaire
 *   (dealerBalances/{uid}) — correction ou sortie. Symétrique de
 *   replenishDealerInventory, mais en SOUSTRACTION.
 *   Blocage sous zéro : le solde ne peut jamais devenir négatif
 *   (INSUFFICIENT_DEALER_BALANCE), aucune écriture dans ce cas.
 *
 * Aucun autre solde n'est touché. db et FieldValue injectés (testabilité).
 */

import { DealerRequestError } from '../errors.js'
import { validateAuthUid, validateInputPayload } from '../dealerRequests/shared.js'
import {
  validateDealerProfile,
  validateInventoryResource,
  validateTransferAmount,
  readDealerBalanceAmount,
  resolveInventoryNetwork,
  isLiquidityResource,
  readDealerLiquidityTotal,
  planLiquidityDebit,
} from './shared.js'
import { DEALER_NETWORKS } from '../config/dealerProfile.js'

export async function decreaseDealerInventoryHandler(request, { db, FieldValue, dealerNetworks = DEALER_NETWORKS }) {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const actorUid = validateAuthUid(request.auth?.uid)

  // ── 2. Payload ─────────────────────────────────────────────────────────────
  const payload = validateInputPayload(request.data, ['resource', 'amount', 'network'])
  const resource = validateInventoryResource(payload.resource) // 'stock' | 'liquidite'
  const amount = validateTransferAmount(payload.amount)
  // Liquidité : casier primaire imposé, le réseau du client est ignoré.
  const network = resolveInventoryNetwork(resource, payload.network, dealerNetworks)
  const isLiquidity = isLiquidityResource(resource)

  // ── 3. Prévalidation profil dealer ─────────────────────────────────────────
  const profileSnap = await db.doc(`users/${actorUid}`).get()
  if (!profileSnap.exists) {
    throw new DealerRequestError('PROFILE_NOT_FOUND', 'Profil utilisateur introuvable.')
  }
  validateDealerProfile(profileSnap.data())

  // ── 4. Transaction : débit inventaire (blocage sous zéro) ──────────────────
  let result
  try {
    result = await db.runTransaction(async (t) => {
      const txProfileSnap = await t.get(db.doc(`users/${actorUid}`))
      if (!txProfileSnap.exists) {
        throw new DealerRequestError('PROFILE_NOT_FOUND', 'Profil utilisateur introuvable.')
      }
      const txProfile = txProfileSnap.data()
      validateDealerProfile(txProfile)

      const balRef = db.doc(`dealerBalances/${actorUid}`)
      const balSnap = await t.get(balRef)
      const balanceData = balSnap.exists ? balSnap.data() : null

      // La liquidité est une caisse unique : on raisonne sur le TOTAL, et le
      // débit consomme le casier primaire d'abord, puis les autres — ce qui
      // rend retirable une liquidité héritée d'un rangement par réseau.
      // Le stock, lui, reste strictement porté par son réseau.
      const previousBalance = isLiquidity
        ? readDealerLiquidityTotal(balanceData, dealerNetworks)
        : readDealerBalanceAmount(balanceData, resource, network)

      let balancesPatch
      if (isLiquidity) {
        // Lance INSUFFICIENT_DEALER_BALANCE avant toute écriture.
        const debitedSlots = planLiquidityDebit(balanceData, amount, dealerNetworks)
        balancesPatch = Object.fromEntries(
          Object.entries(debitedSlots).map(([net, value]) => [net, { liquidite: value }]),
        )
      } else {
        if (previousBalance - amount < 0) {
          throw new DealerRequestError('INSUFFICIENT_DEALER_BALANCE', 'Solde dealer insuffisant pour cette diminution.')
        }
        balancesPatch = { [network]: { [resource]: previousBalance - amount } }
      }

      const newBalance = previousBalance - amount
      const now = FieldValue.serverTimestamp()

      // Set + merge : préserve les champs non touchés (stock ↔ liquidite).
      t.set(balRef, {
        balances: balancesPatch,
        updatedAt: now,
      }, { merge: true })

      const auditRef = db.collection(`dealerBalances/${actorUid}/auditLogs`).doc()
      t.set(auditRef, {
        action: 'DEALER_INVENTORY_DECREASED',
        actorUid,
        actorEmail: txProfile.email ?? null,
        actorName: txProfile.name ?? null,
        actorRole: 'dealer',
        // Un mouvement de liquidité n'a pas de réseau (cf. replenish).
        network: isLiquidity ? null : network,
        resource,
        amount,
        previousBalance,
        newBalance,
        createdAt: now,
      })

      return { previousBalance, newBalance }
    })
  } catch (err) {
    if (err instanceof DealerRequestError) throw err
    throw new DealerRequestError('TRANSACTION_FAILED', 'La transaction a échoué. Veuillez réessayer.')
  }

  return { success: true, resource, previousBalance: result.previousBalance, newBalance: result.newBalance }
}
