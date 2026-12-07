'use client';

import { useEffect, useState } from 'react';
import { Send, History } from 'lucide-react';
import { listAdminCampaigns } from '@beeapp/api-client';
import type { NotificationCampaign, NotificationStatus } from '@/lib/admin/types';
import SendSection from './SendSection';
import HistorySection from './HistorySection';

type Tab = 'enviar' | 'historial';

export default function NotificacionesPage() {
  const [tab, setTab] = useState<Tab>('enviar');
  const [notifications, setNotifications] = useState<NotificationCampaign[]>([]);
  const [editingCampaign, setEditingCampaign] = useState<NotificationCampaign | null>(null);
  const [error, setError] = useState('');

  const loadCampaigns = async () => {
    const rows = await listAdminCampaigns();
    const mapMode = (raw: unknown): NotificationCampaign['modoDestinatario'] => {
      const value = String(raw || '').toLowerCase();
      if (value === 'segment' || value === 'segmento') return 'segmento';
      if (value === 'specific' || value === 'especificos') return 'especificos';
      return 'todos';
    };
    const mapStatus = (raw: unknown): NotificationStatus => {
      const value = String(raw || '').toLowerCase();
      if (value === 'scheduled' || value === 'programada') return 'programada';
      if (value === 'cancelled' || value === 'cancelada') return 'cancelada';
      return 'enviada';
    };
    setNotifications(rows.map((row) => ({
      id: String(row.id || ''),
      titulo: String(row.titulo ?? row.title ?? ''),
      mensaje: String(row.mensaje ?? row.body ?? ''),
      modoDestinatario: mapMode(row.modoDestinatario ?? row.recipient_mode),
      cantidadDestinatarios: Number(row.cantidadDestinatarios ?? row.recipient_count ?? 0),
      fechaEnvio: String(row.fechaEnvio ?? row.sent_at ?? row.scheduled_for ?? row.created_at ?? ''),
      estado: mapStatus(row.estado ?? row.status),
      entregados: Number(row.entregados ?? row.recipient_count ?? 0),
      abiertos: Number(row.abiertos ?? 0),
    })));
  };

  useEffect(() => {
    loadCampaigns().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'No fue posible cargar el historial.');
    });
  }, []);

  const handleSend = () => {
    setTab('historial');
    loadCampaigns().catch(() => undefined);
  };

  const handleCancel = (id: string) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, estado: 'cancelada' } : item)));
  };

  const handleEdit = (campaign: NotificationCampaign) => {
    setEditingCampaign(campaign);
    setTab('enviar');
  };

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-toolbar-heading">
          <span className="page-toolbar-title">Notificaciones push</span>
          <span className="page-toolbar-subtitle">Envía y monitorea comunicaciones a los usuarios de Buddy</span>
        </div>
      </div>

      {error ? <p className="page-toolbar-subtitle">{error}</p> : null}

      <div className="recipient-mode-tabs" style={{ marginBottom: 20 }}>
        <button className={`recipient-mode-tab ${tab === 'enviar' ? 'active' : ''}`} onClick={() => setTab('enviar')}>
          <Send size={15} />
          <span>Enviar</span>
        </button>
        <button className={`recipient-mode-tab ${tab === 'historial' ? 'active' : ''}`} onClick={() => setTab('historial')}>
          <History size={15} />
          <span>Historial</span>
        </button>
      </div>

      {tab === 'enviar' ? (
        <SendSection onSend={handleSend} editingCampaign={editingCampaign} onDoneEditing={() => setEditingCampaign(null)} />
      ) : (
        <HistorySection notifications={notifications} onCancel={handleCancel} onEdit={handleEdit} />
      )}
    </div>
  );
}
