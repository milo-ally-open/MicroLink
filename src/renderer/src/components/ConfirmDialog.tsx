import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "../i18n";

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface Props {
  request: ConfirmDialogRequest | null;
  onClose: () => void;
  onConfirm: (request: ConfirmDialogRequest) => void;
}

export function ConfirmDialog({ request, onClose, onConfirm }: Props) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!request) return;
    cancelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request]);

  if (!request) return null;

  return <div className="modal-backdrop confirm-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="confirm-dialog modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
      <header className="confirm-dialog-heading">
        <span className={`confirm-dialog-icon${request.destructive ? " is-destructive" : ""}`}><AlertTriangle size={18} /></span>
        <h2 id="confirm-dialog-title">{request.title}</h2>
      </header>
      <p className="confirm-dialog-message" id="confirm-dialog-message">{request.message}</p>
      <footer className="confirm-dialog-actions">
        <button ref={cancelRef} className="secondary-button" type="button" onClick={onClose}>{t("cancel")}</button>
        <button className={`primary-button${request.destructive ? " confirm-dialog-destructive" : ""}`} type="button" onClick={() => onConfirm(request)}>{request.confirmLabel}</button>
      </footer>
    </section>
  </div>;
}
