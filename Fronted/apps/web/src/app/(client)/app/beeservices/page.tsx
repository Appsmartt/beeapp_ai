import { Suspense } from 'react';
import BeeServicesWorkspace from '@/components/client/beeservices/BeeServicesWorkspace';
import { AppRouteSkeleton } from '@/components/client/RouteSkeleton';
import { HideVoiceFabOnChats } from '@/components/client/VoiceAssistantFab';

export default function BeeServicesPage() {
  return (
    <>
      <HideVoiceFabOnChats active />
      <Suspense fallback={<AppRouteSkeleton />}>
        <BeeServicesWorkspace />
      </Suspense>
    </>
  );
}
