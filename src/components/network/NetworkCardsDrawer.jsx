import { useState, useCallback } from 'react'
import { useSimpleNetworkData } from '../../hooks/useSimpleNetworkData'
import { activeProfile } from '../../config/activeClientProfile.js'
import NetworkCard from './NetworkCard'

// Cartes de solde affichées = réseaux du profil client actif + la carte Liquidité
// (toujours présente). Le filtrage par profil est conservé (white-label) : seul le
// visuel (rideau repliable + ligne horizontale colorée) reprend le design historique.
const VISIBLE_NETWORK_CARDS = [...activeProfile.networks.enabled, 'Liquidite']

function NetworkCardsDrawer() {
  const [isExpanded, setIsExpanded] = useState(true)
  const { networkData } = useSimpleNetworkData()

  const visibleCards = VISIBLE_NETWORK_CARDS
    .map(network => [network, networkData[network]])
    .filter(([, data]) => data)

  const toggleDrawer = useCallback(() => {
    setIsExpanded(prev => !prev)
  }, [])

  return (
    <div
      data-network-cards
      className="bg-white border-b border-gray-200 shadow-sm"
      aria-label="Soldes opérationnels"
    >
      {/* En-tête / bouton repliable */}
      <div className="flex justify-center items-center gap-4 py-2 bg-gray-50">
        <button
          onClick={toggleDrawer}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors duration-200"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? 'Réduire les cartes réseau' : 'Afficher les cartes réseau'}
        >
          <span>Cartes Réseau</span>
          <svg
            className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      {/* Rideau des cartes (animation) */}
      <div
        className={`
          overflow-hidden transition-all duration-300 ease-in-out
          ${isExpanded ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'}
        `}
      >
        <div className="px-2 sm:px-4 py-3 sm:py-4">
          <div className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 justify-center">
            {visibleCards.map(([network, data]) => (
              <NetworkCard
                key={network}
                network={network}
                stockAmount={data.stock}
                liquiditeAmount={data.liquidite}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Masquer la scrollbar horizontale (mobile) */}
      <style>{`
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </div>
  )
}

export default NetworkCardsDrawer
