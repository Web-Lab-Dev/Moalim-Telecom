function ClientInfoDisplay({ client }) {
  if (!client) {
    return null
  }

  const formatAccounts = () => {
    const accounts = []
    if (client.orange) accounts.push(`Orange: ${client.orange}`)
    if (client.moov) accounts.push(`Moov: ${client.moov}`)
    if (client.telecel) accounts.push(`Telecel: ${client.telecel}`)
    if (client.coris) accounts.push(`Coris: ${client.coris}`)
    if (client.sank) accounts.push(`Sank: ${client.sank}`)
    
    return accounts.join(' | ')
  }

  return (
    <div className="bg-green-100 border border-green-500 rounded p-4 mt-4">
      <h3 className="font-bold text-lg text-gray-800 mb-2">
        {client.nom} {client.prenom}
      </h3>
      <p className="text-gray-700 mb-1">
        <span className="font-medium">Comptes :</span> {formatAccounts()}
      </p>
      {client.numeroPersonnel && (
        <p className="text-gray-700">
          <span className="font-medium">Numéro personnel :</span> {client.numeroPersonnel}
        </p>
      )}
    </div>
  )
}

export default ClientInfoDisplay