/**
 * Profil CLIENT — MOALIM (Moalim Telecom).
 * ─────────────────────────────────────────────────────────────────────────────
 * Moalim utilise l'offre complète : les 5 réseaux, les 6 méthodes de règlement
 * et les 3 types de transaction (Dépôt / Retrait / Crédit). Le profil hérite donc
 * du pilote (superset) et ne restreint rien ; seules la marque et l'identité
 * Firebase sont propres à Moalim.
 *
 * id            = VITE_CLIENT_ID normalisé (minuscules, souligné) → 'moalim'.
 * firebaseProject = id réel du projet Firebase (voir .env : moalim-crm).
 */

import { pilotProfile } from './_pilot.js'

export const moalimProfile = Object.freeze({
  ...pilotProfile,

  // ── Identité ────────────────────────────────────────────────────────────────
  id: 'moalim',
  label: 'MOALIM',
  firebaseProject: 'moalim-crm',

  // ── Marque ─────────────────────────────────────────────────────────────────
  branding: Object.freeze({
    appName: 'MOALIM',
    pwaName: 'Moalim Telecom',
    theme: 'blue',
  }),

  // networks, transactions, cashier, dealer, regional : hérités du pilote
  // (offre complète). À restreindre ici uniquement si Moalim cesse d'utiliser
  // un réseau / une méthode / une fonctionnalité.
})

export default moalimProfile
