import { useEffect, useRef, useState } from "react";

import { api, type ApiDocument } from "@/services/api";

const DOCUMENT_TYPES = [
  "FIR/Complaint",
  "Witness Statement",
  "Court Order",
  "Judgment",
  "Affidavit",
  "Evidence Report",
  "Medical Report",
  "Agreement",
  "Other",
] as const;

type Props = {
  document: ApiDocument;
  onCorrected: (
    documentId: number,
    classification: string | null
  ) => void;
};

export function DocumentClassification({
  document,
  onCorrected,
}: Props) {
  const current = document.document_type ?? "";

  const [selected, setSelected] = useState(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const mounted = useRef(false);
  const inFlight = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setSelected(current);
  }, [current]);

  const known = DOCUMENT_TYPES.some(
    (value) => value === current
  );

  async function save() {
    if (inFlight.current || selected === current) {
      return;
    }

    inFlight.current = true;
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const result = await api.correctDocument(
        document.id,
        {
          field_name: "document_type",
          corrected_value: selected || null,
        }
      );

      if (!mounted.current) return;

      onCorrected(
        document.id,
        result.corrected_value
      );

      setNotice("Classification saved.");
    } catch (err) {
      if (!mounted.current) return;

      setError(
        err instanceof Error
          ? err.message
          : "Unable to save classification."
      );
    } finally {
      inFlight.current = false;

      if (mounted.current) {
        setSaving(false);
      }
    }
  }

  return (
    <div
      className="mt-3 space-y-2"
      data-testid={`document-classification-${document.id}`}
    >
      <div className="text-xs text-muted-foreground">
        Classification:{" "}
        <span className="font-medium text-foreground">
          {current || "Unclassified"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Classification for ${document.file_name}`}
          data-testid={`classification-select-${document.id}`}
          className="h-9 max-w-full rounded-md border bg-background px-2 text-sm"
          value={selected}
          disabled={saving}
          onChange={(event) => {
            setSelected(event.target.value);
            setError("");
            setNotice("");
          }}
        >
          <option value="">Unclassified</option>

          {current && !known && (
            <option value={current}>
              {current} (existing)
            </option>
          )}

          {DOCUMENT_TYPES.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>

        <button
          type="button"
          data-testid={`classification-save-${document.id}`}
          className="h-9 rounded-md border px-3 text-sm font-medium hover:bg-accent disabled:opacity-50"
          disabled={saving || selected === current}
          onClick={save}
        >
          {saving ? "Saving..." : "Save Classification"}
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className="text-xs text-green-600"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="text-xs text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
