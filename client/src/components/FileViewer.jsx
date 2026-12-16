import { useState } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { errorMessage } from '../api/client.js';
import { downloadProtectedFile, openProtectedFile } from '../hooks/useBlobUrl.js';
import Button from './ui/Button.jsx';
import Alert from './ui/Alert.jsx';

// A student's uploaded file as one compact row: its name, plus buttons to view it in a new tab
// or download it. The file is not previewed inside the page and is only fetched when a button
// is pressed. The server only sends it to people allowed to see it (login, permission, scope).
export default function FileViewer({ path, file, title = 'Attached file' }) {
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');

  async function run(name, action) {
    setBusy(name);
    setActionError('');
    try {
      await action();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 px-4 py-3">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-100">
          <FileText className="h-4 w-4 shrink-0 text-accent" /> {title}:
          <span className="truncate font-normal text-muted">{file.originalName}</span>
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" className="px-3 py-1.5 text-xs" loading={busy === 'open'} disabled={Boolean(busy)} onClick={() => run('open', () => openProtectedFile(path))}>
            <ExternalLink className="h-3.5 w-3.5" /> View file
          </Button>
          <Button variant="secondary" className="px-3 py-1.5 text-xs" loading={busy === 'download'} disabled={Boolean(busy)} onClick={() => run('download', () => downloadProtectedFile(path, file.originalName))}>
            <Download className="h-3.5 w-3.5" /> Download
          </Button>
        </div>
      </div>
      {actionError && <Alert tone="error">{actionError}</Alert>}
    </section>
  );
}
