import { useState } from 'react'
import SubTabs from './SubTabs.jsx'
import PlatformNeighborhoods from './PlatformNeighborhoods.jsx'
import PlatformCities from './PlatformCities.jsx'

// Super Admin › Barrios y ciudades: las dos listas que se usan al escribir la
// dirección de una persona, una para todas las campañas. Barrios: abiertos
// (lo nuevo que escriban se puede usar de una y te llega a «Por revisar»).
// Ciudades: cerradas (solo tú agregas). Cada pestaña con cuántos hay por revisar.
const badge = (count) =>
  count ? (
    <span className="ml-1 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
      {count}
    </span>
  ) : null

export default function PlatformPlaces({ pending, onChanged }) {
  const [tab, setTab] = useState('neighborhoods')
  return (
    <div>
      <SubTabs
        tabs={[
          {
            id: 'neighborhoods',
            label: <>Barrios{badge(pending.neighborhoods)}</>,
          },
          {
            id: 'cities',
            label: <>Ciudades{badge(pending.cities)}</>,
          },
        ]}
        active={tab}
        onSelect={setTab}
      />
      {tab === 'neighborhoods' ? <PlatformNeighborhoods onChanged={onChanged} /> : <PlatformCities onChanged={onChanged} />}
    </div>
  )
}
