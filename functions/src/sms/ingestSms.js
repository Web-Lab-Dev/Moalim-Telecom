/**
 * Handler d'ingestion des SMS de la passerelle (endpoint HTTPS onRequest).
 *
 * Pur et testable : entrée normalisée { method, secret, body } + dépendances
 * injectées { db, expectedSecret, serverTimestamp }. Renvoie { status, json } ;
 * l'enveloppe onRequest (index.js) traduit en réponse HTTP.
 *
 * Idempotence : le hash du SMS sert d'ID de document. `create()` échoue si le
 * document existe déjà (renvoi de la passerelle) → réponse « duplicate », aucun
 * doublon. La collection smsInbox est immuable = piste d'audit.
 */

import { SmsGatewayError } from './errors.js'
import {
  SMS_INBOX_COLLECTION,
  computeSmsHash,
  validateHttpMethod,
  validateGatewaySecret,
  validateSmsPayload,
  buildInboxDoc,
} from './shared.js'

/**
 * Mapping sûr erreur → réponse HTTP. Une SmsGatewayError expose son statut et
 * son message (déjà rédigés pour le client) ; toute autre erreur devient un 500
 * générique — le détail interne n'est JAMAIS renvoyé au client.
 */
export function errorToHttp(err) {
  if (err instanceof SmsGatewayError) {
    return { status: err.httpStatus, json: { error: err.message } }
  }
  return { status: 500, json: { error: 'Erreur interne.' } }
}

/**
 * Faut-il journaliser cette erreur ? Oui pour les erreurs inattendues, ET pour
 * le cas « secret serveur non configure » (panne d'exploitation a diagnostiquer,
 * sinon tous les SMS sont rejetes en 500 sans trace — cf. revue M3). Les erreurs
 * 4xx (auth/validation) sont attendues et ne polluent pas les logs.
 */
export function shouldLogError(err) {
  if (!(err instanceof SmsGatewayError)) return true
  return err.code === 'SERVER_MISCONFIGURED'
}

function isAlreadyExists(err) {
  // Admin SDK : ALREADY_EXISTS = code gRPC 6. On tolère aussi le libellé textuel.
  return !!err && (err.code === 6 || err.code === 'already-exists' || /ALREADY_EXISTS/i.test(String(err.message)))
}

export async function ingestSmsHandler({ method, secret, body }, { db, expectedSecret, serverTimestamp }) {
  validateHttpMethod(method)
  validateGatewaySecret(secret, expectedSecret)
  const payload = validateSmsPayload(body)

  const hash = computeSmsHash(payload)
  const doc = buildInboxDoc(payload, { hash, serverTimestamp })
  const ref = db.doc(`${SMS_INBOX_COLLECTION}/${hash}`)

  try {
    await ref.create(doc)
    return { status: 201, json: { status: 'received', id: hash } }
  } catch (err) {
    if (isAlreadyExists(err)) {
      return { status: 200, json: { status: 'duplicate', id: hash } }
    }
    throw err
  }
}
