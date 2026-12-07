'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AlertCircle } from 'lucide-react';

interface DialogRequest {
  id: number;
  kind: 'notice' | 'confirm' | 'input';
  title: string;
  message: string;
  initialValue?: string;
  confirmLabel?: string;
  finish: (accepted: boolean, value: string) => void;
}

const queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
let nextId = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish() {
  listeners.forEach((listener) => listener());
}

function enqueue(request: Omit<DialogRequest, 'id'>) {
  queue.push({ ...request, id: nextId++ });
  publish();
}

export function showNotice(message: string) {
  return new Promise<void>((resolve) => {
    enqueue({ kind: 'notice', title: 'Aviso', message, finish: () => resolve() });
  });
}

export function confirmAction(
  message: string,
  { title = 'Confirmar acción', confirmLabel = 'Confirmar' } = {},
) {
  return new Promise<boolean>((resolve) => {
    enqueue({ kind: 'confirm', title, message, confirmLabel, finish: resolve });
  });
}

export function requestText(message: string, initialValue = '') {
  return new Promise<string | null>((resolve) => {
    enqueue({
      kind: 'input',
      title: 'Completar información',
      message,
      initialValue,
      finish: (accepted, value) => resolve(accepted ? value : null),
    });
  });
}

function Dialog({ request }: { request: DialogRequest }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    } else {
      initialFocusRef.current?.focus();
    }
    return () => { dialog.close(); };
  }, []);

  function finish(accepted: boolean) {
    if (queue[0] !== request) return;
    const value = inputRef.current?.value ?? '';
    dialogRef.current?.close();
    queue.shift();
    publish();
    request.finish(accepted, value);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="app-dialog-title"
      aria-describedby={request.kind === 'input' ? undefined : 'app-dialog-message'}
      onCancel={(event) => {
        event.preventDefault();
        finish(false);
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-neutral-950/50"
    >
      <form
        className="p-6"
        onSubmit={(event) => {
          event.preventDefault();
          finish(true);
        }}
      >
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
          <AlertCircle size={21} aria-hidden="true" />
        </div>
        <h2 id="app-dialog-title" className="text-lg font-semibold">{request.title}</h2>
        {request.kind === 'input' ? (
          <label className="mt-2 block text-sm text-neutral-700">
            {request.message}
            <input
              ref={inputRef}
              type="text"
              defaultValue={request.initialValue}
              className="mt-2 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-neutral-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary"
            />
          </label>
        ) : (
          <p id="app-dialog-message" className="mt-2 whitespace-pre-wrap break-words text-sm text-neutral-700">
            {request.message}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {request.kind !== 'notice' && (
            <button
              ref={initialFocusRef}
              type="button"
              onClick={() => finish(false)}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary"
            >
              Cancelar
            </button>
          )}
          <button
            ref={request.kind === 'notice' ? initialFocusRef : undefined}
            type="submit"
            className="rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            {request.confirmLabel ?? 'Aceptar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function AppDialogs() {
  const request = useSyncExternalStore(subscribe, () => queue[0], () => undefined);
  return request ? <Dialog key={request.id} request={request} /> : null;
}
