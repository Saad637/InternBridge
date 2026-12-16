import { Award, Lock } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Alert from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { internshipStage } from '../../config/internshipStatus.js';

// The student's own final marks, read only.
// The server decides what is shown: nothing until the Internship Incharge releases the marks,
// then only finalized marks, and only this student's own (GET /students/:id/evaluations
// answers 404 for any other student).
export default function MyMarksPage() {
  const { me } = useAuth();
  const studentId = me?.profile?._id;
  const { data, error, loading } = useFetch(studentId ? `/students/${studentId}/evaluations` : null);
  const stage = internshipStage(me?.profile?.internshipStatus);

  return (
    <>
      <PageHeader eyebrow="Student" title="My marks" subtitle="Your internship marks appear here once every evaluator has finalized them and the Internship Incharge has released them." chip={stage.label} />
      {loading && !data && <Spinner />}
      <Alert tone="error">{error}</Alert>
      {data && !data.released && (
        <Card className="flex items-center gap-4 p-6">
          <Lock className="h-8 w-8 shrink-0 text-muted" />
          <div>
            <p className="font-semibold text-white">Marks not released yet</p>
            <p className="text-sm text-muted">{data.message ?? 'Your marks have not been released yet.'} You will see them here as soon as they are.</p>
          </div>
        </Card>
      )}
      {data?.released && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="p-6 text-center">
            <Award className="mx-auto h-10 w-10 text-accent" />
            <p className="mt-3 text-sm text-muted">Total marks obtained</p>
            <p className="mt-1 font-mono text-5xl font-bold text-white">
              {data.total}
              <span className="text-xl text-muted">/{data.outOf}</span>
            </p>
            <p className="mt-2 text-sm text-slate-200">{data.outOf ? `${Math.round((data.total / data.outOf) * 100)}%` : ''}</p>
            <div className="mt-3">
              <Badge tone="sky">Final, released</Badge>
            </div>
          </Card>
          <Card className="p-6 lg:col-span-2">
            <h2 className="mb-3 font-semibold text-white">Breakdown</h2>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line/60 text-[11px] font-bold uppercase tracking-wider text-slate-200">
                <tr>
                  <th className="py-2 font-medium">Assessed by</th>
                  <th className="py-2 text-right font-medium">Obtained</th>
                  <th className="py-2 text-right font-medium">Out of</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/50">
                {data.evaluations.map((e) => (
                  <tr key={e.evaluatorRole}>
                    <td className="py-3">
                      <p className="text-white">{e.label}</p>
                      {e.remarks && <p className="mt-0.5 text-xs text-muted">{e.remarks}</p>}
                    </td>
                    <td className="py-3 text-right font-mono text-white">{e.marks}</td>
                    <td className="py-3 text-right font-mono text-muted">{e.maxMarks}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line/60">
                <tr>
                  <td className="py-3 font-semibold text-white">Total</td>
                  <td className="py-3 text-right font-mono font-bold text-white">{data.total}</td>
                  <td className="py-3 text-right font-mono text-muted">{data.outOf}</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}
