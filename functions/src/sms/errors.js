/**
 * Erreur métier de la passerelle SMS.
 *
 * Porte un `httpStatus` (endpoint HTTPS onRequest) en plus d'un `code` interne.
 * L'enveloppe onRequest mappe httpStatus → réponse ; toute autre erreur devient
 * un 500 générique (jamais de détail interne renvoyé au client).
 */
export class SmsGatewayError extends Error {
  constructor(code, message, httpStatus) {
    super(message)
    this.name = 'SmsGatewayError'
    this.code = code
    this.httpStatus = httpStatus
  }
}
