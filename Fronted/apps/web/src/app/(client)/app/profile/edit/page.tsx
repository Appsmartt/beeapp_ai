'use client';

import Link from 'next/link';
import {
  ArrowLeft,
} from 'lucide-react';

import { EditProfilePanel } from '@/components/client/EditProfilePanel';
import { HideVoiceFabOnChats } from '@/components/client/VoiceAssistantFab';

export default function EditProfilePage() {
  return (
    <div className="h-full min-w-0 overflow-y-auto bg-[#F3EEF8]">
      <HideVoiceFabOnChats active />
      <header className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-[#E4D8F2] bg-[#EFE8F8]/95 px-3 py-2.5 backdrop-blur sm:gap-3 sm:px-5 sm:py-4">
        <Link
          href="/app"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4D8F2] bg-white text-neutral-700 transition-colors hover:bg-[#F7F2FC] sm:h-10 sm:w-10"
          aria-label="Volver a la aplicación"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>

        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-neutral-900">
            Editar perfil
          </h1>
          <p className="text-xs text-[#6B5B8A]">
            Así te ven en chats, estados y tu cuenta.
          </p>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-3xl px-3 py-4 sm:px-6 sm:py-8">
        <EditProfilePanel />
      </main>
    </div>
  );
}
