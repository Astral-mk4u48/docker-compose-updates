"use client";

interface DiffViewerProps {
  diffText: string;
}

interface ParsedDiffLine {
  type: "meta" | "hunk" | "add" | "del" | "context";
  content: string;
  oldLine: number | null;
  newLine: number | null;
}

function parseUnifiedDiff(diffText: string): ParsedDiffLine[] {
  const rawLines = diffText.split("\n");
  const result: ParsedDiffLine[] = [];
  let oldNum = 0;
  let newNum = 0;

  for (const line of rawLines) {
    if (
      line.startsWith("Index:") ||
      line.startsWith("===") ||
      line.startsWith("---") ||
      line.startsWith("+++")
    ) {
      result.push({ type: "meta", content: line, oldLine: null, newLine: null });
      continue;
    }

    if (line.startsWith("@@")) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        oldNum = Number(match[1]);
        newNum = Number(match[2]);
      }
      result.push({ type: "hunk", content: line, oldLine: null, newLine: null });
      continue;
    }

    if (line.startsWith("+")) {
      result.push({ type: "add", content: line, oldLine: null, newLine: newNum });
      newNum += 1;
      continue;
    }

    if (line.startsWith("-")) {
      result.push({ type: "del", content: line, oldLine: oldNum, newLine: null });
      oldNum += 1;
      continue;
    }

    if (line.length > 0 || result.length > 0) {
      result.push({ type: "context", content: line, oldLine: oldNum || null, newLine: newNum || null });
      if (oldNum > 0) oldNum += 1;
      if (newNum > 0) newNum += 1;
    }
  }

  return result;
}

export function DiffViewer({ diffText }: DiffViewerProps) {
  const lines = parseUnifiedDiff(diffText);

  return (
    <div className="overflow-x-auto rounded-sm border border-border bg-surface font-mono text-[13px] leading-6">
      <div className="min-w-[520px]">
        {lines.map((line, index) => {
          const rowClass =
            line.type === "add"
              ? "bg-status-add-bg text-status-add"
              : line.type === "del"
                ? "bg-status-danger-bg text-status-danger"
                : line.type === "hunk"
                  ? "bg-accent-soft text-accent font-medium"
                  : line.type === "meta"
                    ? "bg-surface-muted text-ink-muted"
                    : "text-ink";

          return (
            <div key={index} className={`grid grid-cols-[44px_44px_1fr] ${rowClass}`}>
              <span className="select-none border-r border-border px-2 text-right text-[11px] text-ink-muted">
                {line.oldLine ?? ""}
              </span>
              <span className="select-none border-r border-border px-2 text-right text-[11px] text-ink-muted">
                {line.newLine ?? ""}
              </span>
              <span className="whitespace-pre px-3">{line.content}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
