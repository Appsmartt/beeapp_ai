'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle } from 'lucide-react';

interface AdminInfoRequest {
  id: number;
  title: string;
  description: string;
  buttonLabel: string;
  resolve: () => void;
}

const queue: AdminInfoRequest[] = [];
const listeners = new Set<() => void>();
const EMPTY_SNAPSHOT: readonly AdminInfoRequest[] = [];
let snapshot: readonly AdminInfoRequest[] = EMPTY_SNAPSHOT;
let nextId = 1;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): readonly AdminInfoRequest[] {
  return snapshot;
}

function getServerSnapshot(): readonly AdminInfoRequest[] {
  return EMPTY_SNAPSHOT;
}

function publish() {
  snapshot = queue.length === 0 ? EMPTY_SNAPSHOT : [...queue];
  listeners.forEach((listener) => listener());
}

export function showAdminSuccess(
  description: string,
  title = 'Cambios guardados',
  buttonLabel = 'Entendido',
): Promise<void> {
  return new Promise<void>((resolve) => {
    queue.push({ id: nextId++, title, description, buttonLabel, resolve });
    publish();
  });
}

function closeCurrent(target: AdminInfoRequest) {
  if (queue[0]?.id !== target.id) return;
  queue.shift();
  publish();
  target.resolve();
}

export function AdminInfoDialogHost() {
  const [mounted, setMounted] = useState(false);
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const current = items[0] ?? null;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCurrent(current);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current]);

  if (!mounted || !current) return null;

  return createPortal(
    <div
      className="confirm-dialog-overlay"
      onClick={() => closeCurrent(current)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-info-dialog-title"
    >
      <div className="confirm-dialog" onClick={(event) => event.stopPropagation()}>
        <div
          className="confirm-dialog-icon-wrap"
          style={{ backgroundColor: '#ECFDF5', color: '#059669' }}
        >
          <CheckCircle size={20} />
        </div>
        <span id="admin-info-dialog-title" className="confirm-dialog-title">
          {current.title}
        </span>
        <p className="confirm-dialog-description">{current.description}</p>
        <div className="confirm-dialog-actions">
          <button
            type="button"
            className="confirm-dialog-btn-confirm"
            onClick={() => closeCurrent(current)}
          >
            {current.buttonLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
