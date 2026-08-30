/**
 * Regle de decision (PURE) de la passerelle SMS — v1 « simple ».
 *
 * Ne fait aucun acces Firestore : prend le SMS parse + l'etat client deja
 * resolu, retourne l'action a executer. C'est LA regle metier (testee par
 * caracterisation, cf. CLAUDE.md). L'execution reelle (creation client /
 * transaction / reglement via l'agent systeme) est faite ailleurs, en mode
 * live, et validee sur emulateur.
 *
 * Regle v1 (validee avec l'utilisateur) :
 *   - SMS non reconnu                         -> flag_review (unparsed)
 *   - Recu (retrait), client absent           -> create_client_and_transaction
 *   - Recu, client sans dette                 -> create_transaction (Retrait)
 *   - Recu, client + 1 dette, montant==dette  -> settle_debt (reglement)
 *   - Recu, client + dette (partiel/exces/plusieurs) -> flag_review (ambiguous_debt)
 *   - Transfere (depot)                       -> create_transaction (Depot)
 *
 * Matching client = cross-reseau (par Numero agent de chaque reseau) ; la dette
 * est cherchee sur TOUS les reseaux du client (fait par l'appelant, ici on
 * recoit clientState.debts deja aggrege).
 */

import { mapDirectionToType } from './decision.js'

const NETWORK_TO_PAYMENT_METHOD = {
  Orange: 'Orange Money',
  Moov: 'Moov Money',
  Telecel: 'Telecel Money',
  Coris: 'Coris Money',
  Sank: 'Sank Money',
}

export function networkToPaymentMethod(network) {
  return NETWORK_TO_PAYMENT_METHOD[network] ?? null
}

/**
 * @param {object} parsed  Resultat de parseSms (matched + champs extraits).
 * @param {{ client: {id:string}|null, debts: Array<{draftId:string, remainingAmount:number}> }} clientState
 * @returns {object} Decision { action, ... }.
 */
export function decideSmsAction(parsed, clientState) {
  if (!parsed || !parsed.matched) {
    return { action: 'flag_review', reason: 'unparsed' }
  }

  const operationType = mapDirectionToType(parsed.direction)
  if (!operationType) {
    return { action: 'flag_review', reason: 'unknown_direction' }
  }

  const client = clientState?.client ?? null
  const debts = clientState?.debts ?? []

  // Client absent -> creer client + transaction (pas de dette possible).
  if (!client) {
    return {
      action: 'create_client_and_transaction',
      operationType,
      amount: parsed.amount,
      counterpartyNumber: parsed.counterpartyNumber,
      counterpartyName: parsed.counterpartyName,
      network: parsed.network,
      reference: parsed.reference,
    }
  }

  // Reglement de dette : uniquement pour l'argent RECU (retrait), jamais pour un
  // transfert sortant (depot). v1 : seul le cas propre « 1 dette, montant == dette »
  // est automatise ; tout le reste part en verification humaine.
  if (parsed.direction === 'received' && debts.length > 0) {
    if (debts.length === 1 && debts[0].remainingAmount === parsed.amount) {
      return {
        action: 'settle_debt',
        clientId: client.id,
        draftId: debts[0].draftId,
        amount: parsed.amount,
        paymentMethod: networkToPaymentMethod(parsed.network),
        reference: parsed.reference,
      }
    }
    return { action: 'flag_review', reason: 'ambiguous_debt' }
  }

  // Sinon (depot, ou retrait sans dette) -> creer la transaction du type mappe.
  return {
    action: 'create_transaction',
    clientId: client.id,
    operationType,
    amount: parsed.amount,
    network: parsed.network,
    reference: parsed.reference,
  }
}
