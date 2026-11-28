import { Screen } from '../components/ui'
import { Japi } from '../components/Japi'
import { BottomNav } from '../components/BottomNav'
import { useSession } from '../lib/session'
import { ageLabel } from '../lib/time'
import { EventsSection } from './japi/Events'
import { WeightSection } from './japi/Weight'
import { FoodSection } from './japi/Food'
import { EmergencySection } from './japi/Emergency'
import { PhotosSection } from './japi/Photos'

export function JapiPage() {
  const { family } = useSession()
  if (!family) return null
  const info = family.dog_info ?? {}
  const age = ageLabel(info.birthday)
  return (
    <Screen className="pb-28">
      <header className="flex items-center gap-4 pt-4">
        <Japi size={72} className="shrink-0 ring-4 ring-card" />
        <div className="min-w-0">
          <h1 className="truncate text-[28px] font-bold leading-tight tracking-tight">{family.dog_name}</h1>
          <p className="truncate text-[15px] text-muted">{[info.breed, age].filter(Boolean).join(' · ') || 'Alles rund um sie'}</p>
        </div>
      </header>
      <main className="mt-6 flex flex-col gap-7">
        <EventsSection />
        <FoodSection />
        <WeightSection />
        <PhotosSection />
        <EmergencySection />
      </main>
      <BottomNav dogName={family.dog_name} />
    </Screen>
  )
}
