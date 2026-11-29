"use client";

import { useState, type FormEvent } from "react";

type KycDocumentUploadProps = {
  submissionId: string;
  enabled: boolean;
};

export function KycDocumentUpload({
  submissionId,
  enabled,
}: KycDocumentUploadProps) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setSuccess(false);
    const form = event.currentTarget;
    const formData = new FormData(form);
    formData.set("submissionId", submissionId);
    formData.set("category", "SUPPORTING_DOCUMENT");

    try {
      const response = await fetch("/api/kyc/documents", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        setMessage(result?.error ?? "The document could not be uploaded.");
      } else {
        setSuccess(true);
        setMessage("Encrypted document uploaded.");
        form.reset();
      }
    } catch {
      setMessage("The service is temporarily unavailable. Try again later.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="document-upload-panel">
      <h3>Supporting document</h3>
      {enabled ? (
        <form className="document-upload-form" onSubmit={upload}>
          <label htmlFor="kyc-document">
            Select a PDF, JPEG, or PNG (maximum 5 MB)
          </label>
          <input
            accept="application/pdf,image/jpeg,image/png"
            disabled={pending}
            id="kyc-document"
            name="file"
            required
            type="file"
          />
          <button className="button button-outline" disabled={pending} type="submit">
            {pending ? "Encrypting and uploading…" : "Upload securely"}
          </button>
          <p aria-live="polite" className={success ? "form-success" : "form-error"}>
            {message}
          </p>
        </form>
      ) : (
        <p className="muted-note">
          Document uploads are disabled pending privacy, compliance, and provider
          approval. Do not upload a passport or send identity documents elsewhere.
        </p>
      )}
    </div>
  );
}
