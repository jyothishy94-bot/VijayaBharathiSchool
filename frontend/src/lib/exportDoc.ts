import { Capacitor } from "@capacitor/core";

export interface ExportDocumentInput {
  filename?: string;
  title: string;
  htmlBody: string;
  plainText: string;
}

export type ExportDocumentResult = {
  method: "share" | "download" | "modal" | "print" | "cancelled";
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildStandaloneHtml(title: string, htmlBody: string): string {
  const safeTitle = escapeHtml(title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #FDF6EC;
      color: #0f172a;
      line-height: 1.5;
    }
    .doc-shell {
      max-width: 720px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
    }
    .doc-header {
      background: #244B3C;
      color: #ffffff;
      padding: 18px 22px;
    }
    .doc-header h1 {
      margin: 0;
      font-size: 18px;
      font-family: Georgia, serif;
    }
    .doc-header p {
      margin: 4px 0 0;
      font-size: 12px;
      color: #fde68a;
    }
    .doc-content {
      padding: 20px 22px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #e2e8f0;
      padding: 8px 10px;
      text-align: left;
    }
    th {
      background: #244B3C;
      color: #ffffff;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    tr:nth-child(even) td {
      background: #f8fafc;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 10px;
      margin-top: 14px;
    }
    .summary-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px;
      text-align: center;
    }
    .summary-label {
      font-size: 10px;
      text-transform: uppercase;
      color: #64748b;
      font-weight: 700;
    }
    .summary-value {
      font-size: 14px;
      font-weight: 800;
      color: #244B3C;
      margin-top: 2px;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .doc-shell { border: none; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="doc-shell">
    <div class="doc-header">
      <h1>Vijaya Bharathi English Medium High School</h1>
      <p>Madanapalle &bull; ${safeTitle}</p>
    </div>
    <div class="doc-content">
      ${htmlBody}
    </div>
  </div>
</body>
</html>`;
}

function isMobileOrApk(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function triggerDataUriDownload(filename: string, fullHtml: string): boolean {
  try {
    const safeName =
      filename.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/\.+$/, "") ||
      "VBHS_Document";
    const finalName = safeName.endsWith(".html") ? safeName : `${safeName}.html`;
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`;
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = finalName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

async function copyTextFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "true");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function openDocumentPreviewSheet(
  title: string,
  plainText: string,
  fullHtml: string,
  filename: string
): void {
  const existing = document.getElementById("vbhs-doc-export-modal");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "vbhs-doc-export-modal";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;";

  const card = document.createElement("div");
  card.style.cssText =
    "width:100%;max-width:480px;max-height:85vh;background:#ffffff;border:1px solid #cbd5e1;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 20px 40px rgba(0,0,0,0.2);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;";

  const header = document.createElement("div");
  header.style.cssText =
    "background:#244B3C;color:#ffffff;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px;";

  const titleEl = document.createElement("div");
  titleEl.textContent = title || "Document Preview & Copy";
  titleEl.style.cssText = "font-weight:700;font-size:14px;";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = "Close";
  closeBtn.style.cssText =
    "background:rgba(255,255,255,0.18);color:#ffffff;border:none;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;cursor:pointer;";
  closeBtn.onclick = () => overlay.remove();

  header.appendChild(titleEl);
  header.appendChild(closeBtn);

  const hint = document.createElement("div");
  hint.textContent =
    "Use Copy Full Text to paste into WhatsApp, Notes, or Docs, or Save HTML File.";
  hint.style.cssText =
    "background:#FDF6EC;color:#244B3C;padding:8px 16px;font-size:11px;font-weight:600;border-bottom:1px solid #fde68a;";

  const body = document.createElement("pre");
  body.textContent = plainText;
  body.style.cssText =
    "margin:0;padding:14px 16px;overflow:auto;flex:1;background:#F8FAFC;color:#0f172a;font-size:12px;line-height:1.5;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;";

  const footer = document.createElement("div");
  footer.style.cssText =
    "padding:12px 16px;background:#ffffff;border-top:1px solid #e2e8f0;display:flex;gap:8px;";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.textContent = "Copy Full Text";
  copyBtn.style.cssText =
    "flex:1;padding:10px 12px;border-radius:12px;border:none;background:#244B3C;color:#ffffff;font-size:12px;font-weight:700;cursor:pointer;";
  copyBtn.onclick = async () => {
    const copied = await copyTextFallback(plainText);
    copyBtn.textContent = copied ? "Copied to Clipboard!" : "Select & Copy Above";
    if (copied) {
      copyBtn.style.background = "#059669";
      setTimeout(() => {
        copyBtn.textContent = "Copy Full Text";
        copyBtn.style.background = "#244B3C";
      }, 2200);
    }
  };

  const saveHtmlBtn = document.createElement("button");
  saveHtmlBtn.type = "button";
  saveHtmlBtn.textContent = "Save HTML";
  saveHtmlBtn.style.cssText =
    "padding:10px 14px;border-radius:12px;border:1px solid #fcd34d;background:#FDF6EC;color:#244B3C;font-size:12px;font-weight:700;cursor:pointer;";
  saveHtmlBtn.onclick = () => {
    triggerDataUriDownload(filename, fullHtml);
  };

  footer.appendChild(copyBtn);
  footer.appendChild(saveHtmlBtn);

  card.appendChild(header);
  card.appendChild(hint);
  card.appendChild(body);
  card.appendChild(footer);
  overlay.appendChild(card);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  document.body.appendChild(overlay);
}

export async function downloadFormattedDocument(
  input: ExportDocumentInput
): Promise<ExportDocumentResult> {
  const safeBase =
    (input.filename || input.title || "VBHS_Document")
      .replace(/[^A-Za-z0-9_.-]+/g, "_")
      .replace(/\.txt$/i, "") || "VBHS_Document";
  const htmlFilename = safeBase.endsWith(".html") ? safeBase : `${safeBase}.html`;
  const fullHtml = buildStandaloneHtml(input.title, input.htmlBody);

  if (isMobileOrApk()) {
    // 1. Attempt native sharing first (Android Share / Save to Files / Drive / Print sheet)
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        if (typeof File !== "undefined") {
          const htmlFile = new File([fullHtml], htmlFilename, {
            type: "text/html",
          });
          if (
            typeof navigator.canShare === "function" &&
            navigator.canShare({ files: [htmlFile] })
          ) {
            await navigator.share({
              title: input.title,
              text: input.plainText,
              files: [htmlFile],
            });
            return { method: "share" };
          }
        }
        await navigator.share({
          title: input.title,
          text: input.plainText,
        });
        return { method: "share" };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return { method: "cancelled" };
        }
        // Proceed to data-URI download + preview sheet fallback
      }
    }

    // 2. Trigger data: URI anchor download (no blob: URLs) + open Document Preview & Copy Sheet on WebView
    triggerDataUriDownload(htmlFilename, fullHtml);
    openDocumentPreviewSheet(input.title, input.plainText, fullHtml, htmlFilename);
    return { method: "modal" };
  }

  // Desktop browser: trigger data:text/html download directly
  const downloaded = triggerDataUriDownload(htmlFilename, fullHtml);
  if (!downloaded) {
    openDocumentPreviewSheet(input.title, input.plainText, fullHtml, htmlFilename);
    return { method: "modal" };
  }
  return { method: "download" };
}

export async function printFormattedDocument(
  input: ExportDocumentInput
): Promise<ExportDocumentResult> {
  if (!Capacitor.isNativePlatform() && !isMobileOrApk()) {
    window.print();
    return { method: "print" };
  }
  return downloadFormattedDocument(input);
}
