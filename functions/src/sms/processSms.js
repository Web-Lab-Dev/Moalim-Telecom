/**
 * Orchestrateur de traitement d'un SMS ingere (declenche a la creation d'un
 * document smsInbox). Pur et testable : ne fait AUCUN acces Firestore ici.
 *
 * Enchainement : kill switch -> parse deterministe -> construction de la
 * decision journalisee. En mode « shadow » (defaut), aucune ecriture
 * financiere : `record.applied` reste false. Le declencheur (index.js) se
 * contente d'ecrire `record` dans decisionLog.
 */

import { parseSms } from './parsers/index.js'
import { isGatewayEnabled, resolveGatewayMode, buildDecisionRecord } from './decision.js'

/**
 * @param {string} smsInboxId  ID du document smsInbox (= hash, cle d'idempotence).
 * @param {object} smsDoc      Donnees du SMS { storeId, gatewayId, network, rawBody }.
 * @param {object|null} configData  Contenu de config/smsGateway (ou null si absent).
 * @param {{ serverTimestamp: any }} deps
 * @returns {{ skip: true } | { skip: false, mode: string, record: object }}
 */
export function buildProcessResult(smsInboxId, smsDoc, configData, { serverTimestamp }) {
  if (!isGatewayEnabled(configData)) {
    return { skip: true }
  }

  const mode = resolveGatewayMode(configData)
  const parseResult = parseSms(smsDoc.rawBody, { network: smsDoc.network })
  const record = buildDecisionRecord(
    { smsInboxId, storeId: smsDoc.storeId, gatewayId: smsDoc.gatewayId },
    parseResult,
    { mode, serverTimestamp },
  )

  return { skip: false, mode, record, parseResult }
}
