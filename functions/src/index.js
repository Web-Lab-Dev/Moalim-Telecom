/**
 * Entry point des Cloud Functions V2.
 *
 * Région : europe-west1 — proximité géographique Afrique de l'Ouest (FCFA).
 *
 * Architecture :
 *   - Les handlers métier (confirm/reject) sont dans ./dealerRequests/.
 *   - Ce fichier initialise Admin SDK et enveloppe les handlers en onCall.
 *   - La conversion DealerRequestError → HttpsError est centralisée dans ./callable.js.
 *
 * Ne pas déployer sans audit de sécurité complet.
 * Utiliser exclusivement les émulateurs pendant l'audit : demo-akayis-test.
 */

import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { onCall, onRequest } from 'firebase-functions/v2/https'
import { onDocumentCreated } from 'firebase-functions/v2/firestore'
import { defineSecret } from 'firebase-functions/params'
import { write } from 'firebase-functions/logger'
import { wrapCallable } from './callable.js'
import { ingestSmsHandler, errorToHttp, shouldLogError } from './sms/ingestSms.js'
import { buildProcessResult } from './sms/processSms.js'
import { DECISION_LOG_COLLECTION } from './sms/decision.js'
import { decideSmsAction } from './sms/decideAction.js'
import { resolveClientState, executeDecision } from './sms/executor.js'
import { buildSafeUnexpectedErrorLog, writeSafeErrorLog } from './logging.js'
import { confirmDealerRequestHandler } from './dealerRequests/confirmDealerRequest.js'
import { rejectDealerRequestHandler } from './dealerRequests/rejectDealerRequest.js'
import { createDealerClosureHandler } from './closures/createDealerClosure.js'
import { confirmDealerClosureHandler } from './closures/confirmDealerClosure.js'
import { rejectDealerClosureHandler } from './closures/rejectDealerClosure.js'
import { addTransactionPaymentHandler } from './settlements/addTransactionPayment.js'
import { addTransactionRefundHandler } from './settlements/addTransactionRefund.js'
import { createStoreDealerTransferHandler } from './storeTransfers/createStoreDealerTransfer.js'
import { confirmStoreDealerTransferHandler } from './storeTransfers/confirmStoreDealerTransfer.js'
import { rejectStoreDealerTransferHandler } from './storeTransfers/rejectStoreDealerTransfer.js'
import { replenishDealerInventoryHandler } from './storeTransfers/replenishDealerInventory.js'
import { decreaseDealerInventoryHandler } from './storeTransfers/decreaseDealerInventory.js'
import { createPartnerDepositHandler } from './storeTransfers/createPartnerDeposit.js'

// Garde idempotente : évite "App named '[DEFAULT]' already exists" lors des imports
// dans les tests d'intégration (TC-036) qui s'exécutent après TC-035 dans le même processus.
if (!getApps().length) initializeApp()
const db = getFirestore()
const deps = { db, FieldValue }

export const confirmDealerRequest = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(confirmDealerRequestHandler, deps)
)

export const rejectDealerRequest = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(rejectDealerRequestHandler, deps)
)

export const createDealerClosure = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(createDealerClosureHandler, deps)
)

export const confirmDealerClosure = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(confirmDealerClosureHandler, deps)
)

export const rejectDealerClosure = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(rejectDealerClosureHandler, deps)
)

export const addTransactionPayment = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(addTransactionPaymentHandler, deps)
)

export const addTransactionRefund = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(addTransactionRefundHandler, deps)
)

export const createStoreDealerTransfer = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(createStoreDealerTransferHandler, deps)
)

export const confirmStoreDealerTransfer = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(confirmStoreDealerTransferHandler, deps)
)

export const rejectStoreDealerTransfer = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(rejectStoreDealerTransferHandler, deps)
)

export const replenishDealerInventory = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(replenishDealerInventoryHandler, deps)
)

export const decreaseDealerInventory = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(decreaseDealerInventoryHandler, deps)
)

export const createPartnerDeposit = onCall(
  { region: 'europe-west1', enforceAppCheck: false },
  wrapCallable(createPartnerDepositHandler, deps)
)

// ── Passerelle SMS : ingestion des SMS bruts (endpoint HTTPS) ────────────────
// Secret partagé avec la passerelle (téléphone Android). Configuré via Secret
// Manager : firebase functions:secrets:set SMS_GATEWAY_SECRET.
const SMS_GATEWAY_SECRET = defineSecret('SMS_GATEWAY_SECRET')

export const ingestSms = onRequest(
  // maxInstances borne le coût/abus d'un endpoint public (passerelle = faible volume).
  { region: 'europe-west1', secrets: [SMS_GATEWAY_SECRET], maxInstances: 10 },
  async (req, res) => {
    try {
      const result = await ingestSmsHandler(
        { method: req.method, secret: req.get('X-Gateway-Secret'), body: req.body },
        { db, expectedSecret: SMS_GATEWAY_SECRET.value(), serverTimestamp: FieldValue.serverTimestamp() },
      )
      res.status(result.status).json(result.json)
    } catch (err) {
      // Log sûr des erreurs inattendues ET du cas « secret non configuré » (M3).
      // Les erreurs auth/validation (4xx) sont attendues et non journalisées.
      if (shouldLogError(err)) {
        try {
          writeSafeErrorLog(write, buildSafeUnexpectedErrorLog({ action: 'ingestSms', error: err }))
        } catch { /* le logging ne doit jamais modifier la réponse */ }
      }
      const { status, json } = errorToHttp(err)
      res.status(status).json(json)
    }
  },
)

// ── Passerelle SMS : traitement (parse + décision) à la création d'un SMS ─────
// Déclenché par la création de smsInbox/{smsId}. En mode « shadow » (défaut),
// journalise la décision dans decisionLog SANS aucune écriture financière.
// L'écriture financière réelle (mode « live ») sera branchée ici ultérieurement.
export const processSms = onDocumentCreated(
  { region: 'europe-west1', document: 'smsInbox/{smsId}' },
  async (event) => {
    const snap = event.data
    if (!snap) return
    const smsInboxId = event.params.smsId

    let configData = null
    try {
      const configSnap = await db.doc('config/smsGateway').get()
      configData = configSnap.exists ? configSnap.data() : null
    } catch {
      configData = null // défaut sûr : shadow, activé
    }

    const smsDoc = snap.data()
    const result = buildProcessResult(
      smsInboxId,
      smsDoc,
      configData,
      { serverTimestamp: FieldValue.serverTimestamp() },
    )
    if (result.skip) return

    // Idempotence : decisionLog/{smsId} (= hash). create() échoue si déjà traité →
    // on n'exécute la décision qu'à la PREMIÈRE création (jamais deux fois).
    try {
      await db.doc(`${DECISION_LOG_COLLECTION}/${smsInboxId}`).create(result.record)
    } catch (err) {
      const alreadyExists = err?.code === 6 || /ALREADY_EXISTS/i.test(String(err?.message))
      if (!alreadyExists) {
        try {
          writeSafeErrorLog(write, buildSafeUnexpectedErrorLog({ action: 'processSms', error: err }))
        } catch { /* le logging ne doit jamais faire échouer le trigger */ }
      }
      return // déjà traité (ou erreur loggée) → ne pas ré-exécuter
    }

    // SMS non reconnu → journalisé, rien à décider.
    if (result.record.status !== 'parsed') return

    // Résolution client (cross-réseau) + décision. Lecture seule → sûr même en shadow.
    try {
      const { parseResult } = result
      const clientState = await resolveClientState(db, {
        storeId: smsDoc.storeId,
        counterpartyNumber: parseResult.counterpartyNumber,
        network: parseResult.network,
      })
      const decision = decideSmsAction(parseResult, clientState)
      const update = { decision, decidedAt: FieldValue.serverTimestamp() }

      // Exécution UNIQUEMENT en mode live. En shadow : on journalise la décision
      // proposée sans aucune écriture financière.
      if (result.mode === 'live') {
        const storeSnap = await db.doc(`stores/${smsDoc.storeId}`).get()
        const storeName = storeSnap.exists ? (storeSnap.data().name ?? null) : null
        const execution = await executeDecision(decision, {
          db, FieldValue,
          storeId: smsDoc.storeId,
          storeName,
          systemUid: configData?.systemActorUid,
        })
        update.execution = execution
        update.applied = decision.action !== 'flag_review'
      }

      await db.doc(`${DECISION_LOG_COLLECTION}/${smsInboxId}`).set(update, { merge: true })
    } catch (err) {
      try {
        writeSafeErrorLog(write, buildSafeUnexpectedErrorLog({ action: 'processSms.decide', error: err }))
      } catch { /* le logging ne doit jamais faire échouer le trigger */ }
    }
  },
)
