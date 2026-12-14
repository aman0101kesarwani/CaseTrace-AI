import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/atoms/button";
import { Input } from "@/atoms/input";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/atoms/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/atoms/dialog";

import {
  api,
  ApiDocument,
  ApiExtractedDate,
} from "@/services/api";

type Props = {
  caseId: number;
  documents: ApiDocument[];
};

export const ExtractedDates = ({
  caseId,
  documents,
}: Props) => {
  const [dates, setDates] = useState<ApiExtractedDate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] =
    useState<ApiExtractedDate | null>(null);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] =
    useState<string | null>(null);
  const [notice, setNotice] =
    useState<string | null>(null);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setDates([]);
    setError(null);
    setEditing(null);
    setNotice(null);

    api.dates(caseId)
      .then((result) => {
        if (active) setDates(result);
      })
      .catch((e: unknown) => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load extracted dates."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [caseId, documents]);

  const openEditor = (item: ApiExtractedDate) => {
    setEditing(item);
    setValue(item.normalized_date);
    setEditError(null);
    setNotice(null);
  };

  const save = async () => {
    if (!editing || saving) return;

    if (!value) {
      setEditError("A corrected date is required.");
      return;
    }

    if (value === editing.normalized_date) {
      setEditError("The corrected date has not changed.");
      return;
    }

    setSaving(true);
    setEditError(null);

    try {
      const result = await api.correctDate(editing.id, {
        field_name: "normalized_date",
        corrected_value: value,
      });

      setDates((previous) =>
        previous
          .map((item) =>
            item.id === result.extracted_date_id
              ? {
                  ...item,
                  normalized_date: result.corrected_value,
                }
              : item
          )
          .sort((a, b) =>
            a.normalized_date.localeCompare(b.normalized_date)
          )
      );

      setEditing(null);
      setNotice("Date correction saved successfully.");

      try {
        const refreshed = await api.dates(caseId);
        setDates(refreshed);
      } catch {
        setNotice(
          "Correction saved. Reload the case to refresh all dates."
        );
      }
    } catch (e) {
      setEditError(
        e instanceof Error
          ? e.message
          : "Unable to save date correction."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Extracted Dates ({dates.length})
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Review extracted date expressions and correct their
          normalized values without changing source evidence.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && (
          <p className="text-sm">Loading extracted dates...</p>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}

        {!loading && !error && dates.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No extracted dates are available for this case.
          </p>
        )}

        <div className="max-h-[480px] space-y-3 overflow-y-auto">
          {dates.map((item) => {
            const document = documents.find(
              (doc) => doc.id === item.document_id
            );

            return (
              <div
                key={item.id}
                data-testid={`extracted-date-${item.id}`}
                className="rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-medium">
                      {item.normalized_date}
                    </div>

                    <p className="text-sm">
                      Original: {item.original_text}
                    </p>

                    <p className="text-xs text-muted-foreground">
                      Extraction confidence:{" "}
                      {item.confidence == null
                        ? "Unavailable"
                        : `${Math.round(item.confidence * 100)}%`}
                    </p>

                    <Link
                      className="text-sm text-primary underline"
                      to={`/cases/${caseId}/documents/${item.document_id}/pages/${item.page_number}?highlight=${encodeURIComponent(item.original_text)}`}
                    >
                      {document?.file_name ??
                        `Document ${item.document_id}`}
                      {" - Page "}
                      {item.page_number}
                    </Link>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditor(item)}
                  >
                    Edit Date
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <Dialog
          open={editing !== null}
          onOpenChange={(open) => {
            if (!open && !saving) setEditing(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Extracted Date</DialogTitle>
            </DialogHeader>

            <div className="space-y-3">
              <p className="text-sm">
                Original expression: {editing?.original_text}
              </p>

              <p className="text-sm text-muted-foreground">
                Current date: {editing?.normalized_date}
              </p>

              <label
                htmlFor="corrected-extracted-date"
                className="text-sm font-medium"
              >
                Corrected date
              </label>

              <Input
                id="corrected-extracted-date"
                type="date"
                value={value}
                disabled={saving}
                onChange={(e) => setValue(e.target.value)}
              />

              {editError && (
                <p role="alert" className="text-sm text-red-600">
                  {editError}
                </p>
              )}

              <p className="text-xs text-muted-foreground">
                The original source and associated events
                will not be modified.
              </p>

              <Button
                onClick={save}
                disabled={
                  saving ||
                  !value ||
                  value === editing?.normalized_date
                }
              >
                {saving ? "Saving..." : "Save Date"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
};