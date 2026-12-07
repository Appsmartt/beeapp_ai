import { ProfileSectionPage } from '@/components/client/ProfileSectionPage';
import { DevicesPanel } from '@/components/client/DevicesPanel';
import { PhoneSignInPanel } from '@/components/client/PhoneSignInPanel';

export default function DevicesPage() {
  return (
    <ProfileSectionPage
      wide
      title="Dispositivos"
      description="Sesiones activas y acceso con código QR."
    >
      <PhoneSignInPanel />
      <DevicesPanel />
    </ProfileSectionPage>
  );
}
