'use client';

import { ArrowLeft, UserPlus } from 'lucide-react';
import ChatCreateMenu from './ChatCreateMenu';
import { ChatSection } from './chatSections';

interface ChatPanelTabsProps {
  section: ChatSection;
  onSectionChange: (section: ChatSection) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
  onNewCommunity: () => void;
  onNewContact?: () => void;
  onBack?: () => void;
}

/** Título del panel izquierdo según la opción activa del sidebar de Chat */
const PANEL_TITLE: Record<ChatSection, string> = {
  chats: 'Chats',
  communities: 'Comunidades',
  contacts: 'Contactos',
  discover: 'Descubrir red',
  calls: 'Llamadas',
  statuses: 'Estados',
  ai: 'Chats',
  archived: 'Chats archivados',
};

export default function ChatPanelTabs({
  section,
  onNewChat,
  onNewGroup,
  onNewCommunity,
  onNewContact,
  onBack,
}: ChatPanelTabsProps) {
  const isDiscover = section === 'discover';

  return (
    <div className="bg-white border-b border-neutral-100 sticky top-0 z-20">
      {/* Title & Create button header row */}
      <div className={`flex items-center justify-between ${isDiscover ? 'px-3 sm:px-5 sm:pt-4 sm:pb-3' : 'px-5 pt-4 pb-3'}`}>
        <div className="flex min-w-0 items-center gap-2">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className={`rounded-xl text-neutral-700 hover:bg-neutral-100 ${isDiscover ? 'grid h-11 w-11 shrink-0 place-items-center sm:h-8 sm:w-8' : 'p-1.5'}`}
              aria-label="Volver a chats"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : null}
          <h1 className={`truncate font-semibold text-neutral-900 ${isDiscover ? 'text-base sm:text-xl' : 'text-xl'}`}>
            {PANEL_TITLE[section]}
          </h1>
        </div>
        {isDiscover ? (
          <button
            type="button"
            onClick={onNewContact}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-neutral-100 sm:h-9 sm:w-9"
            aria-label="Crear contacto"
          >
            <UserPlus className="w-5 h-5 text-brand-primary" />
          </button>
        ) : (
          <ChatCreateMenu
            onNewChat={onNewChat}
            onNewGroup={onNewGroup}
            onNewCommunity={onNewCommunity}
          />
        )}
      </div>
    </div>
  );
}
