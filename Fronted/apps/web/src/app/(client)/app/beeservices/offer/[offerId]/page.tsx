'use client';

import { useParams } from 'next/navigation';
import { PublicOffer } from '@/components/client/beeservices/buyer/BuyerScreens';
import { HideVoiceFabOnChats } from '@/components/client/VoiceAssistantFab';

export default function Page() {
  const params = useParams<{ offerId: string }>();
  return (
    <>
      <HideVoiceFabOnChats active />
      <PublicOffer offerId={params.offerId} />
    </>
  );
}
