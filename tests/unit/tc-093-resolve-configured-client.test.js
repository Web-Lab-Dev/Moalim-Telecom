/**
 * TC-093 — resolveConfiguredClient : le client ciblé par les générateurs.
 *
 * Ce résolveur alimente les hooks `predeploy` de firebase.json. Deux propriétés
 * comptent, et elles tirent dans des sens opposés :
 *
 *   • il doit trouver le client sans qu'on l'écrive en dur (sinon la configuration
 *     de déploiement redevient fausse au client suivant) ;
 *   • il ne doit JAMAIS deviner. Un repli sur un client arbitraire ferait générer
 *     des artefacts pour le mauvais client — pire que pas de génération du tout.
 *
 * Les entrées sont injectées : aucun accès au vrai .env, aucun ordre de test
 * dépendant de l'environnement de la machine.
 */

import { describe, it, expect } from 'vitest'
import { resolveConfiguredClient, lireCleEnv } from '../../scripts/lib/resolveConfiguredClient.mjs'

describe('TC-093 — priorité des sources', () => {
  it('CLIENT_ID prime sur tout le reste', () => {
    const r = resolveConfiguredClient({
      env: { CLIENT_ID: 'moalim', VITE_CLIENT_ID: 'taofic_ajagbe' },
      envFileContent: 'VITE_CLIENT_ID=pilot',
    })
    expect(r).toBe('moalim')
  })

  it('VITE_CLIENT_ID de l\'environnement prime sur le fichier .env', () => {
    const r = resolveConfiguredClient({
      env: { VITE_CLIENT_ID: 'taofic_ajagbe' },
      envFileContent: 'VITE_CLIENT_ID=moalim',
    })
    expect(r).toBe('taofic_ajagbe')
  })

  it('repli sur le fichier .env quand l\'environnement est muet', () => {
    const r = resolveConfiguredClient({ env: {}, envFileContent: 'VITE_CLIENT_ID=moalim' })
    expect(r).toBe('moalim')
  })

  it('les espaces sont neutralisés', () => {
    expect(resolveConfiguredClient({ env: { CLIENT_ID: '  moalim  ' } })).toBe('moalim')
  })
})

describe('TC-093 — aucun repli silencieux', () => {
  it('rien nulle part → LÈVE', () => {
    expect(() => resolveConfiguredClient({ env: {}, envFileContent: null })).toThrow(/Client non déterminé/)
  })

  it('valeurs vides ou blanches → LÈVE (pas de client vide accepté)', () => {
    expect(() => resolveConfiguredClient({ env: { CLIENT_ID: '   ' }, envFileContent: null })).toThrow()
    expect(() => resolveConfiguredClient({ env: {}, envFileContent: 'VITE_CLIENT_ID=' })).toThrow()
    expect(() => resolveConfiguredClient({ env: {}, envFileContent: 'VITE_CLIENT_ID="  "' })).toThrow()
  })

  it('.env sans la clé → LÈVE', () => {
    expect(() => resolveConfiguredClient({
      env: {},
      envFileContent: 'VITE_FIREBASE_PROJECT_ID=moalim-crm\n# VITE_CLIENT_ID=commente',
    })).toThrow()
  })
})

describe('TC-093 — lecture du .env', () => {
  it('ignore commentaires et lignes vides, accepte les guillemets', () => {
    const contenu = [
      '# commentaire',
      '',
      'AUTRE=valeur',
      '  VITE_CLIENT_ID = "moalim" ',
    ].join('\n')
    expect(lireCleEnv(contenu, 'VITE_CLIENT_ID')).toBe('moalim')
  })

  it('ne confond pas une clé avec un préfixe d\'une autre', () => {
    const contenu = 'VITE_CLIENT_ID_LEGACY=pilot\nVITE_CLIENT_ID=moalim'
    expect(lireCleEnv(contenu, 'VITE_CLIENT_ID')).toBe('moalim')
  })

  it('une valeur contenant « = » est préservée entièrement', () => {
    expect(lireCleEnv('CLE=a=b=c', 'CLE')).toBe('a=b=c')
  })

  it('clé absente → null', () => {
    expect(lireCleEnv('AUTRE=1', 'VITE_CLIENT_ID')).toBeNull()
  })
})
