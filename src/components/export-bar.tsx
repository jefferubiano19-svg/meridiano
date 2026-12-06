import { useState } from "react";
import { downloadExcel, downloadPdf, releaseDownload, type ExportSheet } from "@/lib/export/download";

type Kind = "pdf" | "excel";

/** Extensión y nombre de cada tipo de archivo. */
const KINDS: Record<Kind, { ext: string; label: string }> = {
  pdf: { ext: "pdf", label: "PDF" },
  excel: { ext: "xlsx", label: "Excel" },
};

export function ExportBar({
  filename,
  title,
  build,
}: {
  filename: string;
  title: string;
  build: () => ExportSheet;
}) {
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ href: string; name: string; kind: Kind } | null>(null);

  async function run(kind: Kind) {
    setBusy(kind);
    setError(null);
    try {
      const sheet = build();
      const href = kind === "excel" ? await downloadExcel(filename, sheet) : downloadPdf(filename, title, sheet);
      setFile((current) => {
        if (current) releaseDownload(current.href);
        return { href, name: `${filename}.${KINDS[kind].ext}`, kind };
      });
    } catch {
      setError("No se pudo armar el archivo.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <KindButton kind="pdf" busy={busy} onClick={() => void run("pdf")} />
      <KindButton kind="excel" busy={busy} onClick={() => void run("excel")} />
      {file ? (
        <a
          href={file.href}
          download={file.name}
          className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-xs text-accent-fg"
        >
          Bajar {KINDS[file.kind].label}
        </a>
      ) : null}
      {error ? <span className="text-xs text-muted">{error}</span> : null}
    </div>
  );
}

function KindButton({ kind, busy, onClick }: { kind: Kind; busy: Kind | null; onClick: () => void }) {
  const label = KINDS[kind].label;
  return (
    <button
      type="button"
      disabled={busy != null}
      onClick={onClick}
      className="h-10 rounded-full bg-elevated px-4 text-xs uppercase tracking-wider text-fg disabled:opacity-60"
    >
      {busy === kind ? `${label}…` : label}
    </button>
  );
}
