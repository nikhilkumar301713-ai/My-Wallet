import { useState } from "react";
import { Camera, FileImage, ScanLine } from "lucide-react";
import Modal from "./Modal.jsx";
import TransactionEditor from "./TransactionEditor.jsx";
import api from "../utils/axiosInstance.js";
import { errorMessage } from "../utils/finance.js";

export default function ExtractedEntry({ mode, close, saved }) {
  const receipt = mode === "receipt";
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [extraction, setExtraction] = useState(null);
  function select(selected) {
    if (!selected || busy) return;
    if (selected.size > 5 * 1024 * 1024 || !selected.size) {
      setError("Choose an image up to 5 MB.");
      setFile(null);
      return;
    }
    setError("");
    setFile(selected);
  }

  async function extract(event) {
    event.preventDefault();
    if (busy || (receipt ? !file : !text.trim())) return;
    setBusy(true);
    setError("");
    try {
      const options = receipt ? { headers: { "Content-Type": "application/octet-stream" } } : undefined;
      const { data } = await api.post("/entry-drafts/" + (receipt ? "receipt" : "text"), receipt ? file : { text }, options);
      setExtraction(data);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  if (extraction) return <TransactionEditor extraction={extraction} close={close} saved={saved} />;

  return <Modal title={receipt ? "Scan receipt" : "Describe expense"} onClose={close}>
    <form className="wallet-finance" onSubmit={extract}>
      {receipt ? <>
        <p>Upload a JPEG, PNG, or WebP up to 5 MB. My Wallet scans the image privately and discards it after extraction.</p>
        <div className="receipt-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          event.preventDefault();
          select(event.dataTransfer.files[0]);
        }}>
          <FileImage size={22} />
          <strong>{file ? file.name : "Drop a receipt here"}</strong>
          <label>Choose a receipt image<input aria-label="Choose a receipt image" type="file"
            accept="image/jpeg,image/png,image/webp" onChange={(event) => select(event.target.files[0])} disabled={busy} /></label>
        </div>
        <label className="field-label"><span className="wallet-actions"><Camera size={16} /> Take a photo</span>
          <input type="file" aria-label="Take a photo" accept="image/jpeg,image/png,image/webp" capture="environment"
            onChange={(event) => select(event.target.files[0])} disabled={busy} /></label>
      </> : <label className="field-label">Description<textarea value={text} onChange={(event) => setText(event.target.value)}
        maxLength={600} rows={4} required disabled={busy} placeholder="Spent ₹250 on lunch today." /></label>}
      {busy && <p role="status">{receipt ? "Reading the receipt…" : "Preparing a transaction draft…"}</p>}
      {error && <p className="wallet-error" role="alert">{error}</p>}
      <div className="wallet-actions form-footer">
        <button type="button" onClick={close}>Cancel</button>
        <button className="wallet-primary" disabled={busy || (receipt ? !file : !text.trim())}>
          <ScanLine size={16} />{receipt ? "Extract receipt" : "Create draft"}
        </button>
      </div>
    </form>
  </Modal>;
}
