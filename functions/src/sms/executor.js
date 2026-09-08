/**
 * Exécuteur des décisions de la passerelle SMS (mode « live »).
 *
 * Deux couches :
 *   - Helpers PURS (testés sans émulateur) : matching réseau, calcul de dette,
 *     construction des payloads (transaction / client / règlement).
 *   - Intégration Firestore (Admin SDK) : resolveClientState + executeDecision.
 *     NON testée sans émulateur → à valider sur émulateur avant activation live.
 *
 * Réutilise la logique financière déjà testée :
 *   - Règlement d'une dette  → addTransactionPaymentHandler (parité TC-081).
 *   - Impact soldes création → applyInitialTransactionImpact (caractérisé).
 */

import { addTransactionPaymentHandler } from '../settlements/addTransactionPayment.js'
import { normalizeNetworkBalances, applyInitialTransactionImpact } from '../settlements/financialUtils.js'

const PENDING_STATUS = 'Non Terminées'
const GLOBAL_CLIENTS = 'globalClients'

function normType(t) {
  return String(t || '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// ── Helpers purs ─────────────────────────────────────────────────────────────

/** Champ « Numéro agent » du réseau sur la fiche client (ex. 'orange'). */
export function agentFieldForNetwork(network) {
  return String(network).toLowerCase()
}

/** Reste dû d'un draft (même convention que addTransactionRefund). */
export function draftRemaining(draft) {
  if (draft.remainingAmount !== undefined && draft.remainingAmount !== null) {
    return draft.remainingAmount
  }
  const original = draft.originalAmount ?? draft.montant ?? 0
  const paid = draft.paidAmount ?? 0
  const refunded = draft.refundedAmount ?? 0
  return original - paid + refunded
}

/** Dettes en cours d'un client (Crédits non soldés), au format attendu par decideSmsAction. */
export function outstandingDebts(drafts) {
  return (drafts || [])
    .filter((d) => normType(d.type) === 'credit' && draftRemaining(d) > 0)
    .map((d) => ({ draftId: d.id, remainingAmount: draftRemaining(d), network: d.reseau }))
}

/** Draft de transaction créé depuis un SMS (en attente, tagué source). */
export function buildTransactionPayload({ operationType, amount, network, reference, clientId }) {
  return {
    type: operationType,
    montant: amount,
    clientId,
    reseau: network,
    statut: PENDING_STATUS,
    source: 'sms-gateway',
    smsReference: reference,
  }
}

/** Nouveau client créé depuis un SMS (numéro rangé dans le champ du réseau). */
export function buildClientPayload({ counterpartyName, counterpartyNumber, network }, { storeId, storeName }) {
  return {
    nom: counterpartyName || 'Client SMS',
    [agentFieldForNetwork(network)]: counterpartyNumber,
    registeredStoreId: storeId,
    registeredStoreName: storeName ?? null,
    source: 'sms-gateway',
  }
}

/** Payload de règlement pour addTransactionPaymentHandler (idempotence = référence SMS). */
export function buildSettlementData({ draftId, amount, paymentMethod, reference }) {
  return { draftId, amount, paymentMethod, idempotencyKey: reference }
}

// ── Intégration Firestore (Admin SDK) — à valider sur émulateur avant live ───

/** Résout le client (match cross-réseau par Numéro agent) + ses dettes en cours. */
export async function resolveClientState(db, { storeId, counterpartyNumber, network }) {
  const field = agentFieldForNetwork(network)
  const snap = await db.collection(GLOBAL_CLIENTS)
    .where(field, '==', counterpartyNumber)
    .where('registeredStoreId', '==', storeId)
    .limit(1)
    .get()

  if (snap.empty) return { client: null, debts: [] }

  const doc = snap.docs[0]
  const client = { id: doc.id, ...doc.data() }
  const draftsSnap = await db.collection(`clients/${storeId}/drafts`)
    .where('clientId', '==', client.id)
    .get()
  const drafts = draftsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  return { client, debts: outstandingDebts(drafts) }
}

/** Crée un draft de transaction + met à jour les soldes (même impact que la saisie manuelle). */
async function createTransactionDraft(db, FieldValue, storeId, payload) {
  return db.runTransaction(async (t) => {
    const balanceRef = db.doc(`clients/${storeId}/networkBalances/current`)
    const balSnap = await t.get(balanceRef)
    const currentBalances = normalizeNetworkBalances(balSnap.exists ? balSnap.data() : {})
    const nextBalances = applyInitialTransactionImpact(currentBalances, payload)
    const draftRef = db.collection(`clients/${storeId}/drafts`).doc()
    const now = FieldValue.serverTimestamp()
    t.set(draftRef, { ...payload, createdAt: now, updatedAt: now })
    t.set(balanceRef, { balances: nextBalances, updatedAt: now }, { merge: true })
    return draftRef.id
  })
}

/**
 * Exécute une décision (mode live). Réutilise le handler de règlement testé pour
 * la branche « solder » ; crée client/transaction via Admin SDK pour les autres.
 * `settlementHandler` injectable pour les tests.
 */
export async function executeDecision(decision, deps) {
  const {
    db, FieldValue, storeId, storeName, systemUid,
    settlementHandler = addTransactionPaymentHandler,
  } = deps

  switch (decision.action) {
    case 'settle_debt': {
      await settlementHandler({ auth: { uid: systemUid }, data: buildSettlementData(decision) }, { db, FieldValue })
      return { executed: 'settle_debt', draftId: decision.draftId }
    }
    case 'create_transaction': {
      const draftId = await createTransactionDraft(db, FieldValue, storeId, buildTransactionPayload(decision))
      return { executed: 'create_transaction', draftId }
    }
    case 'create_client_and_transaction': {
      const clientRef = db.collection(GLOBAL_CLIENTS).doc()
      await clientRef.set({ ...buildClientPayload(decision, { storeId, storeName }), createdAt: FieldValue.serverTimestamp() })
      const draftId = await createTransactionDraft(db, FieldValue, storeId, buildTransactionPayload({ ...decision, clientId: clientRef.id }))
      return { executed: 'create_client_and_transaction', clientId: clientRef.id, draftId }
    }
    default:
      return { executed: 'none' }
  }
}
