/** Browser file helpers: download a text file, and print an HTML document (Save as PDF). */

export function downloadText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens the browser print dialog for a self-contained HTML document (hidden iframe, no popup).
 * In the dialog, choose "Save as PDF". Nothing is uploaded: the PDF is made by the browser.
 */
export function printHtml(html: string, title: string): void {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.title = title;
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  iframe.srcdoc = html;
  iframe.onload = () => {
    const previous = document.title;
    document.title = title; // default PDF file name in Chrome / Edge
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        document.title = previous;
        iframe.remove();
      }, 1000);
    }
  };
  document.body.appendChild(iframe);
}
