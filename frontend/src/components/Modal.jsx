import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

export default function Modal({ title, onClose, children }) {
  const id = useId();
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => { if (node.open) node.close(); };
  }, []);
  return <dialog ref={dialog} className="wallet-modal" aria-labelledby={id} onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <div className="modal-heading"><h2 id={id}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
    </div>
    {children}
  </dialog>;
}
