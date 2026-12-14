import { useEffect, useRef, useState } from "react";
import {
  api,
  type ApiGraphRelationship,
} from "@/services/api";

type Props = {
  relationship: ApiGraphRelationship;
  onRefresh: () => Promise<void>;
};

const TYPES = ["INVOLVED_IN", "ASSOCIATED_WITH"];

export function RelationshipCorrection({
  relationship,
  onRefresh,
}: Props) {
  const id = relationship.postgres_id;

  const properties = (
    relationship.properties ?? {}
  ) as Record<string, unknown>;

  const description =
    typeof properties.description === "string"
      ? properties.description
      : "";

  const [field, setField] = useState<
    "relationship_type" | "description"
  >("relationship_type");

  const [value, setValue] = useState(relationship.type);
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

  const original =
    field === "relationship_type"
      ? relationship.type
      : description;

  useEffect(() => {
    setValue(original);
  }, [original, field]);

  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !TYPES.includes(relationship.type)
  ) {
    return null;
  }

  async function save() {
    if (
      inFlight.current ||
      !value.trim() ||
      value === original ||
      typeof id !== "number"
    ) return;

    inFlight.current = true;
    setSaving(true);
    setError("");
    setNotice("");

    try {
      await api.correctRelationship(id, {
        field_name: field,
        corrected_value: value,
      });

      if (mounted.current) {
        setNotice(
          "Correction saved. Graph synchronization may be pending."
        );
      }

      try {
        await onRefresh();
      } catch {
        if (mounted.current) {
          setError(
            "Correction saved, but graph refresh failed. Reload the case."
          );
        }
      }
    } catch (err) {
      if (mounted.current) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to save correction."
        );
      }
    } finally {
      inFlight.current = false;

      if (mounted.current) {
        setSaving(false);
      }
    }
  }

  return (
    <div
      className="space-y-3 rounded-md border p-3"
      data-testid={`relationship-correction-${id}`}
    >
      <h5 className="font-semibold">
        Correct Relationship
      </h5>

      <select
        aria-label="Relationship correction field"
        className="w-full rounded-md border bg-background p-2"
        value={field}
        disabled={saving}
        onChange={(event) => {
          setField(
            event.target.value as
              "relationship_type" | "description"
          );
          setNotice("");
          setError("");
        }}
      >
        <option value="relationship_type">
          Relationship Type
        </option>
        <option value="description">
          Description
        </option>
      </select>

      {field === "relationship_type" ? (
        <select
          aria-label="Relationship type"
          data-testid={`relationship-type-${id}`}
          className="w-full rounded-md border bg-background p-2"
          value={value}
          disabled={saving}
          onChange={(event) => setValue(event.target.value)}
        >
          {TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      ) : (
        <textarea
          aria-label="Relationship description"
          data-testid={`relationship-description-${id}`}
          className="min-h-24 w-full rounded-md border bg-background p-2"
          value={value}
          maxLength={10000}
          disabled={saving}
          onChange={(event) => setValue(event.target.value)}
        />
      )}

      <button
        type="button"
        data-testid={`relationship-save-${id}`}
        className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
        disabled={
          saving ||
          !value.trim() ||
          value === original
        }
        onClick={save}
      >
        {saving ? "Saving..." : "Save Correction"}
      </button>

      {notice && (
        <p role="status" className="text-xs">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        Source evidence, endpoints and extraction confidence
        remain unchanged.
      </p>
    </div>
  );
}
