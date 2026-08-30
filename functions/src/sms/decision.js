/**
 * Logique de decision (pure) de la passerelle SMS.
 *
 * En mode « shadow » (defaut au pilote), on construit une decision journalisee
 * dans `decisionLog` SANS aucune ecriture financiere : on mesure l'exactitude
 * avant d'activer le mode « live ». L'ecriture financiere reelle (creation
 * client + transaction) est faite ailleurs, uniquement en mode live et apres
 * validation.
 */

/** Journal des decisions (audit explicable). Immuable cote client. */
export const DECISION_LOG_COLLECTION = 'decisionLog'

// Mapping metier valide avec l'utilisateur (Orange Money BF) :
//   received (« Vous avez recu ... »)   -> Retrait
//   sent     (« vous avez transfere ») -> Depot
const DIRECTION_TO_TYPE = {
  received: 'Retrait',
  sent: 'Dépôt',
}

export function mapDirectionToType(direction) {
  return DIRECTION_TO_TYPE[direction] ?? null
}

/** Mode courant, defaut SUR = shadow (jamais d'ecriture financiere par defaut). */
export function resolveGatewayMode(configData) {
  return configData?.mode === 'live' ? 'live' : 'shadow'
}

/** Kill switch : active par defaut (config absente = pipeline actif en shadow). */
export function isGatewayEnabled(configData) {
  return configData?.enabled !== false
}

/**
 * Construit l'enregistrement de decision (journal `decisionLog`).
 * En shadow, `applied` reste false : aucune transaction/clientn'est ecrit.
 */
export function buildDecisionRecord(sms, parseResult, { mode, serverTimestamp }) {
  const base = {
    smsInboxId: sms.smsInboxId,
    storeId: sms.storeId,
    gatewayId: sms.gatewayId ?? null,
    mode,
    applied: false,
    createdAt: serverTimestamp,
  }

  if (!parseResult.matched) {
    return { ...base, status: 'unparsed' }
  }

  return {
    ...base,
    status: 'parsed',
    network: parseResult.network,
    direction: parseResult.direction,
    operationType: mapDirectionToType(parseResult.direction),
    amount: parseResult.amount,
    counterpartyNumber: parseResult.counterpartyNumber,
    counterpartyName: parseResult.counterpartyName,
    newBalance: parseResult.newBalance,
    reference: parseResult.reference,
  }
}
