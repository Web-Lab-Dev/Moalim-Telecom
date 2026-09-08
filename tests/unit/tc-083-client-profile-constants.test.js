/**
 * TC-083 — Caractérisation : les constantes front dérivent du profil client actif.
 *
 * Phase 1 du produit pilote : NETWORK_OPTIONS / TRANSACTION_TYPES / PAYMENT_METHODS
 * ne sont plus codées en dur mais dérivées de config/clients.
 *
 * Ce test VERROUILLE le principe « extraire sans changer » : sous le profil TAOFIC,
 * les valeurs doivent être STRICTEMENT identiques à celles codées en dur avant la
 * Phase 1. Les profils sont RÉSOLUS EXPLICITEMENT (resolveProfile), jamais lus depuis
 * VITE_CLIENT_ID : le test doit rester vert quel que soit le client déployé, sinon il
 * casse à chaque nouveau client sans qu'aucune régression ne se soit produite.
 *
 * Le second axe couvre MOALIM (offre complète, multi-réseaux) pour prouver que la
 * dérivation suit réellement le profil et ne renvoie pas des constantes figées.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { resolveProfile } from '../../config/clients/index.js'

const TAOFIC = resolveProfile('taofic_ajagbe')
const MOALIM = resolveProfile('moalim')

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('../../src/config/activeClientProfile.js')
})

/**
 * Recharge les modules de constantes avec un profil actif injecté.
 * Même mécanisme que TC-092 : les constantes sont évaluées à l'import, il faut
 * donc réinitialiser le registre de modules avant chaque chargement.
 */
async function loadConstantsWith(profile) {
  vi.resetModules()
  vi.doMock('../../src/config/activeClientProfile.js', () => ({ activeProfile: profile }))
  const utils = await import('../../src/utils/constants.js')
  const dealer = await import('../../src/constants/dealerConstants.js')
  return { ...utils, ...dealer }
}

describe('TC-083 — profil TAOFIC : valeurs historiques figées (extraire sans changer)', () => {
  it('NETWORK_OPTIONS = un seul réseau (Orange)', async () => {
    const { NETWORK_OPTIONS } = await loadConstantsWith(TAOFIC)
    expect(NETWORK_OPTIONS).toEqual(['Orange'])
  })

  it('TRANSACTION_TYPES = Dépôt/Retrait, sans Crédit', async () => {
    const { TRANSACTION_TYPES } = await loadConstantsWith(TAOFIC)
    expect(TRANSACTION_TYPES).toEqual([
      { value: 'Dépôt', label: 'Dépôt' },
      { value: 'Retrait', label: 'Retrait' },
    ])
  })

  it('PAYMENT_METHODS = Orange Money, Cash', async () => {
    const { PAYMENT_METHODS } = await loadConstantsWith(TAOFIC)
    expect(PAYMENT_METHODS).toEqual(['Orange Money', 'Cash'])
  })

  it('DEALER_NETWORK = Orange et profil mono-réseau', async () => {
    const { DEALER_NETWORK, DEALER_NETWORKS, IS_DEALER_MULTI_NETWORK } = await loadConstantsWith(TAOFIC)
    expect(DEALER_NETWORK).toBe('Orange')
    expect(DEALER_NETWORKS).toEqual(['Orange'])
    expect(IS_DEALER_MULTI_NETWORK).toBe(false)
  })
})

describe('TC-083 — profil MOALIM : offre complète, multi-réseaux', () => {
  it('NETWORK_OPTIONS suit les réseaux du profil (plusieurs)', async () => {
    const { NETWORK_OPTIONS } = await loadConstantsWith(MOALIM)
    expect(NETWORK_OPTIONS).toEqual(MOALIM.networks.enabled)
    expect(NETWORK_OPTIONS.length).toBeGreaterThan(1)
  })

  it('TRANSACTION_TYPES inclut Crédit', async () => {
    const { TRANSACTION_TYPES } = await loadConstantsWith(MOALIM)
    expect(TRANSACTION_TYPES.map(t => t.value)).toEqual(MOALIM.transactions.types)
    expect(TRANSACTION_TYPES.map(t => t.value)).toContain('Crédit')
  })

  it('PAYMENT_METHODS suit les méthodes du profil', async () => {
    const { PAYMENT_METHODS } = await loadConstantsWith(MOALIM)
    expect(PAYMENT_METHODS).toEqual(MOALIM.transactions.paymentMethods)
  })

  it('IS_DEALER_MULTI_NETWORK = true', async () => {
    const { DEALER_NETWORKS, IS_DEALER_MULTI_NETWORK } = await loadConstantsWith(MOALIM)
    expect(DEALER_NETWORKS).toEqual(MOALIM.dealer.networks)
    expect(IS_DEALER_MULTI_NETWORK).toBe(true)
  })
})

describe('TC-083 — dérivation réelle (anti-codage en dur)', () => {
  it('changer de profil change les constantes', async () => {
    const taofic = await loadConstantsWith(TAOFIC)
    const moalim = await loadConstantsWith(MOALIM)
    expect(taofic.NETWORK_OPTIONS).not.toEqual(moalim.NETWORK_OPTIONS)
    expect(taofic.PAYMENT_METHODS).not.toEqual(moalim.PAYMENT_METHODS)
  })

  // Garde-fou d'environnement : activeClientProfile applique un repli TOLÉRANT sur
  // le profil pilote quand VITE_CLIENT_ID est inconnu (simple console.warn). Un .env
  // mal configuré passerait donc inaperçu — sauf ici.
  it('le profil actif est un profil du registre, pas un repli silencieux', async () => {
    const { activeProfile } = await import('../../src/config/activeClientProfile.js')
    // resolveProfile LÈVE sur un id inconnu là où activeClientProfile se rabat en
    // silence sur le pilote : comparer les deux fait échouer le test au lieu de
    // laisser passer un .env cassé.
    expect(activeProfile.id).toBe(resolveProfile(import.meta.env.VITE_CLIENT_ID).id)
  })
})
