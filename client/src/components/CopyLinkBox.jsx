import { useRef } from 'react';
import { Copy, Link2 } from 'lucide-react';
import Button from './ui/Button.jsx';
import { toast } from './ui/Toast.jsx';

// Copies text to the clipboard. Uses the Clipboard API, and the older "select and copy"
// way when the page is not on https/localhost or the browser refuses. Returns true on success.
export async function copyText(text, inputEl) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the older way */
  }
  try {
    if (!inputEl) return false;
    inputEl.focus();
    inputEl.select();
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

// The site supervisor link with a Copy link button beside it.
export default function CopyLinkBox({ url, label = 'Site supervisor link' }) {
  const input = useRef(null);
  async function copy() {
    if (await copyText(url, input.current)) toast.success('Link copied to the clipboard.');
    else toast.error('Could not copy automatically. Select the link and press Ctrl+C.');
  }
  return (
    <div className="rounded-xl border border-line bg-ink-900/60 p-3">
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
        <Link2 className="h-3.5 w-3.5 text-accent" /> {label}
      </p>
      <div className="flex gap-2">
        <input
          ref={input}
          readOnly
          aria-label={label}
          value={url}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-lg border border-line bg-ink-950/60 px-3 py-2 font-mono text-xs text-white outline-none focus:border-accent"
        />
        <Button type="button" variant="secondary" className="shrink-0 px-3 py-2 text-xs" onClick={copy}>
          <Copy className="h-4 w-4" /> Copy link
        </Button>
      </div>
    </div>
  );
}
