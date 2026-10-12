/**
 * TC-091 — Le payload d'un mouvement de LIQUIDITÉ ne porte jamais de réseau.
 *
 * Pendant du contrôle serveur TC-090, côté client : la liquidité est une caisse
 * unique, donc le service n'envoie aucun réseau pour cette ressource — même si
 * l'appelant en fournit un (reste d'état d'interface, appel programmatique…).
 *
 * Le stock, lui, continue de porter son réseau : c'est la distinction que
 * TC-088 protège pour la compatibilité de déploiement.
 *
 * Exécution : npx vitest run --config vitest.config.js --environment=node tests/unit/tc-091-*.test.js
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  callable: vi.fn(() => Promise.resolve({ data: { success: true } })),
  httpsCallable: vi.fn(() => mocks.callable),
}))

vi.mock('firebase/functions', () => ({ httpsCallable: mocks.httpsCallable }))
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), onSnapshot: vi.fn(),
  query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
}))
vi.mock('../../src/config/firebase', () => ({ functions: {}, db: {} }))

import {
  replenishDealerInventory,
  decreaseDealerInventory,
} from '../../src/services/storeTransferService'

beforeEach(() => vi.clearAllMocks())

const lastPayload = () => mocks.callable.mock.calls[0][0]

describe('TC-091 — la liquidité n\'emporte aucun réseau dans le payload', () => {
  it('replenishDealerInventory liquidité AVEC network → le réseau est écarté', async () => {
    await replenishDealerInventory({ resource: 'liquidite', amount: '500', network: 'Moov' })
    expect(mocks.callable).toHaveBeenCalledWith({ resource: 'liquidite', amount: 500 })
    expect('network' in lastPayload()).toBe(false)
  })

  it('decreaseDealerInventory liquidité AVEC network → le réseau est écarté', async () => {
    await decreaseDealerInventory({ resource: 'liquidite', amount: '500', network: 'Moov' })
    expect(mocks.callable).toHaveBeenCalledWith({ resource: 'liquidite', amount: 500 })
    expect('network' in lastPayload()).toBe(false)
  })

  it('le stock, lui, continue de porter son réseau', async () => {
    await replenishDealerInventory({ resource: 'stock', amount: '1000', network: 'Moov' })
    expect(mocks.callable).toHaveBeenCalledWith({ resource: 'stock', amount: 1000, network: 'Moov' })
  })
})
