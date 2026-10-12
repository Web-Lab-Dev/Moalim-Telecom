/**
 * TC-092 — Quand l'interface dealer propose-t-elle de choisir un réseau ?
 *
 * Règle : seulement pour le STOCK, et seulement si le profil est multi-réseaux.
 * La liquidité est une caisse unique — proposer « Orange / Moov / … » pour un
 * ajout de liquidité est la question qui n'a pas de réponse, et c'est le défaut
 * corrigé ici. Pendants : TC-091 (payload) et TC-090 (contrainte serveur).
 *
 * Exécution : npx vitest run --config vitest.config.js --environment=node tests/unit/tc-092-*.test.js
 */

import { describe, it, expect } from 'vitest'
import { showsNetworkSelector } from '../../src/utils/dealerInventory'

describe('TC-092 — le sélecteur de réseau ne concerne que le stock', () => {
  it('stock sur profil multi-réseaux : le choix est proposé', () => {
    expect(showsNetworkSelector('stock', true)).toBe(true)
  })

  it('liquidité sur profil multi-réseaux : aucun choix de réseau', () => {
    expect(showsNetworkSelector('liquidite', true)).toBe(false)
  })

  it('stock sur profil mono-réseau : rien à choisir', () => {
    expect(showsNetworkSelector('stock', false)).toBe(false)
  })

  it('liquidité sur profil mono-réseau : rien à choisir non plus', () => {
    expect(showsNetworkSelector('liquidite', false)).toBe(false)
  })
})
