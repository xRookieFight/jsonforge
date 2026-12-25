import { ReactNode, useEffect, useRef } from "react";
import { X } from "lucide-react";

interface Props {
  title: string;
  open: boolean;
  onClose(): void;
  children: ReactNode;
  width?: number;
}

export function ModalShell({ title, open, onClose, children, width = 480 }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog ref={ref} className="jf-modal__backdrop" aria-label={title} onCancel={onClose}
      onKeyDown={e => e.stopPropagation()} onMouseDown={onClose}>
      <div
        className="jf-modal__shell"
        style={{ width }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div className="jf-modal__header">
          <span>{title}</span>
          <button type="button" aria-label="Close" className="jf-icon-btn" onClick={onClose}>
            <X size={14} strokeWidth={2} />
          </button>
        </div>
        <div className="jf-modal__body">{children}</div>
      </div>
    </dialog>
  );
}
