import { useEffect, useMemo, useState } from 'react';
import { Briefcase, CalendarClock, ExternalLink, Search } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useBlobUrl } from '../../hooks/useBlobUrl.js';
import Card from '../../components/ui/Card.jsx';
import Input from '../../components/ui/Input.jsx';
import Alert from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import ManageOpportunities from '../staff/ManageOpportunities.jsx';
import { isInterningStudent } from '../../config/navigation.js';

// Only http(s) links become clickable (the server checks this too).
export function safeLink(link) {
  try {
    return ['http:', 'https:'].includes(new URL(link).protocol) ? link : null;
  } catch {
    return null;
  }
}

function Poster({ opportunity }) {
  const url = useBlobUrl(opportunity.hasPoster ? `/opportunities/${opportunity._id}/poster` : null, opportunity.updatedAt);
  if (!url) {
    return (
      <div className="grid h-40 place-items-center bg-gradient-to-br from-ink-800 to-ink-850">
        <Briefcase className="h-10 w-10 text-muted" />
      </div>
    );
  }
  return <img src={url} alt={`Poster for ${opportunity.title}`} className="h-40 w-full object-cover" />;
}

// A whole card is one link: clicking the poster or the button opens the company's job page in a new tab.
function OpportunityCard({ opportunity }) {
  const link = safeLink(opportunity.link);
  const closes = opportunity.closesAt ? new Date(opportunity.closesAt) : null;
  return (
    <Card className="flex flex-col overflow-hidden">
      <a href={link ?? undefined} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden>
        <Poster opportunity={opportunity} />
      </a>
      <div className="flex flex-1 flex-col p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">{opportunity.company}</p>
        <h2 className="mt-1 font-semibold text-white">{opportunity.title}</h2>
        {opportunity.description && <p className="mt-2 line-clamp-3 text-sm text-muted">{opportunity.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <span className="flex items-center gap-1 text-xs text-muted">
            {closes && (
              <>
                <CalendarClock className="h-3.5 w-3.5" /> Closes {closes.toLocaleDateString()}
              </>
            )}
          </span>
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-strong"
            >
              Apply on company site <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function OpportunitiesPage() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const { can, me } = useAuth();
  const canManage = can('opportunities:manage');
  // A student who is already doing an internship does not see the board (the menu link is hidden too).
  const hidden = isInterningStudent(me);

  useEffect(() => {
    if (hidden) return;
    api
      .get('/opportunities')
      .then(({ data }) => setList(data.opportunities))
      .catch((err) => {
        setError(errorMessage(err));
        setList([]);
      });
  }, [version, hidden]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!list || !q) return list;
    return list.filter((o) => `${o.title} ${o.company} ${o.description ?? ''}`.toLowerCase().includes(q));
  }, [list, query]);

  if (hidden) {
    return (
      <>
        <PageHeader eyebrow="Student" title="Opportunities" />
        <Card className="p-6 text-sm text-muted">You are already doing an internship, so the opportunities board is hidden. Your documents are on the My documents page.</Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={canManage ? 'Internship Incharge' : 'Student'}
        title="Opportunities"
        subtitle={canManage ? 'Post company links and posters. Students are taken to the job page when they click.' : "Posted by the Internship Incharge. Click a post to open the company's job page."}
        chip={list ? list.length : null}
      />
      {canManage && <ManageOpportunities onChanged={() => setVersion((v) => v + 1)} />}
      <div className="mb-6 max-w-sm">
        <Input aria-label="Search opportunities" placeholder="Search company or role" value={query} onChange={(e) => setQuery(e.target.value)} trailing={<Search className="h-4 w-4 text-muted" />} />
      </div>
      <Alert tone="error">{error}</Alert>
      {shown === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted">{query ? 'No posts match your search.' : 'Nothing posted yet. Check back soon.'}</Card>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((o) => (
            <OpportunityCard key={o._id} opportunity={o} />
          ))}
        </div>
      )}
    </>
  );
}
