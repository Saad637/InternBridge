import { useRef, useState } from 'react';
import { Camera, FileText, Upload, X } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useBlobUrl, openProtectedFile } from '../../hooks/useBlobUrl.js';
import Card from '../../components/ui/Card.jsx';
import Input from '../../components/ui/Input.jsx';
import Button from '../../components/ui/Button.jsx';
import Alert from '../../components/ui/Alert.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import CompletenessBar from '../../components/CompletenessBar.jsx';
import { toast } from '../../components/ui/Toast.jsx';
import { cnicError, formatCnic, phoneError } from '../../config/studentIdentity.js';

// Read-only row for the academic details only staff can change.
function Info({ label, value }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="font-mono text-slate-100">{value ?? '–'}</dd>
    </div>
  );
}

// Small "choose file and upload" control used for the CV and the photo.
function FileUpload({ kind, accept, label, onUploaded }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    const body = new FormData();
    body.append('file', file);
    try {
      await api.post(`/me/files/${kind}`, body);
      await onUploaded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      input.current.value = '';
    }
  }

  return (
    <div>
      <input ref={input} type="file" accept={accept} className="hidden" aria-label={label} onChange={(e) => upload(e.target.files[0])} />
      <Button variant="secondary" loading={busy} onClick={() => input.current.click()}>
        <Upload className="h-4 w-4" /> {label}
      </Button>
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
}

export default function ProfilePage() {
  const { user, me, reload } = useAuth();
  const profile = me.profile ?? {};
  const [form, setForm] = useState({ phone: profile.phone ?? '', cnic: profile.cnic ?? '' });
  const [skills, setSkills] = useState(profile.skills ?? []);
  const [skillText, setSkillText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const errors = { phone: phoneError(form.phone), cnic: cnicError(form.cnic) };
  const photoUrl = useBlobUrl(profile.photoFileKey ? '/me/files/photo' : null, profile.photoFileKey);

  function addSkill(e) {
    e.preventDefault();
    const s = skillText.trim();
    if (s && !skills.includes(s) && skills.length < 30) setSkills([...skills, s]);
    setSkillText('');
  }

  async function save(e) {
    e.preventDefault();
    if (errors.phone || errors.cnic) {
      setMessage({ tone: 'error', text: 'Fix the highlighted fields before saving.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    // Only send fields that have a value: the server checks the format of each one.
    const body = { skills };
    if (form.phone.trim()) body.phone = form.phone.trim();
    if (form.cnic.trim()) body.cnic = form.cnic.trim();
    try {
      await api.patch('/me/profile', body);
      await reload();
      toast.success('Profile saved.');
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader eyebrow="Student" title="My profile" subtitle="Keep this complete: staff and companies see it when you apply." chip={me.completeness ? `${me.completeness.percent}% complete` : null} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card className="p-6 text-center">
            <div className="mx-auto grid h-28 w-28 place-items-center overflow-hidden rounded-full bg-ink-800 ring-2 ring-line">
              {photoUrl ? <img src={photoUrl} alt="Your profile" className="h-full w-full object-cover" /> : <Camera className="h-8 w-8 text-muted" />}
            </div>
            <p className="mt-3 font-semibold text-white">{user.name}</p>
            <p className="text-sm text-muted">{user.email}</p>
            <div className="mt-4 flex justify-center">
              <FileUpload kind="photo" accept="image/png,image/jpeg" label={profile.photoFileKey ? 'Change photo' : 'Upload photo'} onUploaded={reload} />
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="mb-2 font-semibold text-white">Academic details</h2>
            <p className="mb-2 text-xs text-muted">Only the internship office can change these.</p>
            <dl className="divide-y divide-line/50">
              <Info label="Registration no." value={profile.regNo} />
              <Info label="Program" value={profile.program?.code} />
              <Info label="Semester" value={profile.semester} />
              <Info label="Section" value={profile.section} />
              <Info label="CGPA" value={profile.cgpa} />
            </dl>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card className="p-6">
            <CompletenessBar completeness={me.completeness} />
          </Card>

          <Card className="p-6">
            <h2 className="mb-4 font-semibold text-white">Personal details</h2>
            <form onSubmit={save} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Phone number"
                  type="tel"
                  inputMode="tel"
                  placeholder="+92 300 1234567"
                  hint="International format with the country code, like +92 300 1234567 or +44 20 7946 0958."
                  error={errors.phone}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
                <Input
                  label="CNIC"
                  inputMode="numeric"
                  placeholder="12345-1234567-1"
                  hint="13 digits; the dashes are added for you."
                  maxLength={15}
                  error={errors.cnic}
                  value={form.cnic}
                  onChange={(e) => setForm({ ...form, cnic: formatCnic(e.target.value) })}
                />
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold text-slate-100">Skills (add at least 3)</p>
                <div className="mb-2 flex flex-wrap gap-2">
                  {skills.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent-strong">
                      {s}
                      <button type="button" aria-label={`Remove ${s}`} onClick={() => setSkills(skills.filter((x) => x !== s))}>
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    className="flex-1"
                    aria-label="New skill"
                    placeholder="e.g. React"
                    value={skillText}
                    onChange={(e) => setSkillText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addSkill(e)}
                  />
                  <Button type="button" variant="secondary" onClick={addSkill}>
                    Add
                  </Button>
                </div>
              </div>
              <Alert tone={message?.tone}>{message?.text}</Alert>
              <Button type="submit" loading={saving} disabled={Boolean(errors.phone || errors.cnic)}>
                Save details
              </Button>
            </form>
          </Card>

          <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-3">
              <FileText className="h-8 w-8 text-accent" />
              <div>
                <p className="font-semibold text-white">Your CV</p>
                <p className="text-sm text-muted">{profile.cvFileKey ? 'Uploaded. Upload again to replace it.' : 'PDF only, up to 10 MB.'}</p>
              </div>
            </div>
            <div className="flex gap-2">
              {profile.cvFileKey && (
                <Button variant="ghost" onClick={() => openProtectedFile('/me/files/cv')}>
                  View
                </Button>
              )}
              <FileUpload kind="cv" accept="application/pdf" label={profile.cvFileKey ? 'Replace CV' : 'Upload CV'} onUploaded={reload} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
