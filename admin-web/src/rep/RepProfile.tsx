// Profile: who you are, your ward, your office team (people who can sign in
// for you), photos, office hours and help. Name, ward, areas, corporation and
// RWAs are set by the Super Admin. The office team sees this without controls.
import { useEffect, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { BadgeCheck, Clock, Image as ImageIcon, Mail, MessageCircle, Plus, UserRound, Users, X } from 'lucide-react';
import { confirmDialog } from '../components/ConfirmDialog';
import { friendlyError, isOwner, isSignedOut, repApi } from './api';
import { useRep } from './context';
import { fullNumber } from './format';
import type { RepProfile as Profile, TeamMember } from './types';
import { Avatar, Modal, Spinner } from './ui';
import { usePictureEditor } from './usePictureEditor';

const ACCESS_LABEL: Record<TeamMember['access'], string> = {
  assistant: 'Personal assistant · can post and reply for you',
  office: 'Office · can view complaints only',
};
const HOURS_PRESETS = ['Mon-Sat, 10-1', 'Mon-Fri, 10-5', 'Mon-Sat, 10-1 and 5-7', 'Sunday, 11-1'];
const SUPPORT_WHATSAPP = '918882004800';
const SUPPORT_EMAIL = 'support@anytimehelp.com';
const EMPTY_MEMBER = { name: '', phone: '', access: 'office' as TeamMember['access'] };

export default function RepProfile() {
  const { me, setMe } = useRep();
  const pics = usePictureEditor();
  const [sheet, setSheet] = useState<'hours' | 'team' | null>(null);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState('');
  const [member, setMember] = useState(EMPTY_MEMBER);

  useEffect(() => {
    // A failed refresh keeps showing the saved profile; a dead login signs out on its own
    repApi.get<Profile>('/me').then((res) => setMe(res.data)).catch(() => {});
  }, [setMe]);

  const owner = isOwner(me);
  const team = me?.office_team || [];
  const memberOk = !!member.name.trim() && /^[6-9]\d{9}$/.test(member.phone);

  const save = async (request: () => Promise<{ data: Profile }>, done: string, fallback: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await request();
      setMe(res.data);
      setSheet(null);
      toast.success(done);
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, fallback));
    } finally {
      setSaving(false);
    }
  };

  const saveHours = (e: FormEvent) => {
    e.preventDefault();
    save(() => repApi.put<Profile>('/me/office-hours', { office_hours: hours.trim() }), 'Office hours saved', 'Could not save. Please try again.');
  };

  const addMember = (e: FormEvent) => {
    e.preventDefault();
    if (!memberOk) return;
    const name = member.name.trim();
    save(() => repApi.post<Profile>('/me/team', { ...member, name }), `${name} can now sign in with their mobile number`, 'Could not add. Please try again.');
  };

  const removeMember = async (m: TeamMember) => {
    const ok = await confirmDialog({ title: `Remove ${m.name}?`, message: 'They will be signed out at once.', confirmText: 'Remove', danger: true });
    if (ok) save(() => repApi.delete<Profile>(`/me/team/${m._id}`), `${m.name} removed`, 'Could not remove. Please try again.');
  };

  const wardRows = [
    ['Ward', me?.ward || '-'],
    ['Areas', (me?.areas || []).join(', ') || '-'],
    ['RWAs linked', (me?.rwas || []).join(', ') || '-'],
    ['Residents on app', fullNumber(me?.residents || 0)],
  ];

  return (
    <div className="rp-page">
      <header className="rp-title"><div><h1>Profile</h1><p>Your details, office team and settings</p></div></header>

      {me && !owner ? (
        <div className="rp-filter"><span><Users size={16} /> Signed in as {me.signed_in_as} ({me.role === 'assistant' ? 'personal assistant' : 'office'}) for {me.name}.</span></div>
      ) : null}

      <section className="rp-card rp-pad rp-id">
        <div className="rp-hero-photo">
          <Avatar src={me?.photo} name={me?.name} size={76} />
          {pics.busy === 'photo' ? <div className="rp-busy round"><Spinner size={20} /></div> : null}
        </div>
        <div className="rp-grow">
          <h2>{me?.name}{me?.verified ? <BadgeCheck size={19} className="rp-verified" aria-label="Verified" /> : null}</h2>
          <p>{[me?.designation, me?.ward ? `Ward ${me.ward}` : ''].filter(Boolean).join(', ')}</p>
          {me?.organisation ? <p className="rp-muted">{me.organisation}</p> : null}
        </div>
      </section>

      <div className="rp-cols even">
        <div>
          <section>
            <div className="rp-head"><h2>Ward</h2></div>
            <div className="rp-card rp-rows">
              {wardRows.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
            </div>
          </section>
          <section>
            <div className="rp-head"><h2>Settings</h2></div>
            <div className="rp-card rp-rows">
              {owner ? (
                <>
                  <button type="button" onClick={() => pics.open('photo')} disabled={!!pics.busy}><UserRound size={18} /><span>Profile photo</span>{pics.busy === 'photo' ? <Spinner size={16} /> : <b>Change</b>}</button>
                  <button type="button" onClick={() => pics.open('cover')} disabled={!!pics.busy}><ImageIcon size={18} /><span>Cover photo</span>{pics.busy === 'cover' ? <Spinner size={16} /> : <b>Change</b>}</button>
                  <button type="button" onClick={() => { setHours(me?.office_hours || ''); setSheet('hours'); }}><Clock size={18} /><span>Office hours</span><b>{me?.office_hours || 'Add'}</b></button>
                </>
              ) : <div><Clock size={18} /><span>Office hours</span><b>{me?.office_hours || '-'}</b></div>}
            </div>
          </section>
        </div>

        <div>
          <section>
            <div className="rp-head">
              <h2>Office team</h2>
              {owner ? <button type="button" className="rp-link" onClick={() => { setMember(EMPTY_MEMBER); setSheet('team'); }}><Plus size={16} /> Add office staff</button> : null}
            </div>
            <div className="rp-card rp-rows">
              {team.length === 0 ? <div><span className="rp-muted">Nobody added yet</span></div> : team.map((m) => (
                <div key={m._id}>
                  <Avatar name={m.name} size={38} />
                  <span className="rp-member"><strong>{m.name}</strong><small>{ACCESS_LABEL[m.access]}{m.phone ? ` · ${m.phone}` : ''}</small></span>
                  {owner ? <button type="button" className="rp-round red" onClick={() => removeMember(m)} disabled={saving} aria-label={`Remove ${m.name}`}><X size={16} /></button> : null}
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="rp-head"><h2>Help & support</h2></div>
            <div className="rp-card rp-rows">
              <a href={`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent('Hi, I need help with the Public Representative dashboard.')}`} target="_blank" rel="noreferrer"><MessageCircle size={18} color="#16A34A" /><span>Chat on WhatsApp</span></a>
              <a href={`mailto:${SUPPORT_EMAIL}`}><Mail size={18} /><span>{SUPPORT_EMAIL}</span></a>
            </div>
            <p className="rp-muted" style={{ marginTop: 10 }}>To change your name, ward, areas, corporation or RWAs, please contact the admin.</p>
          </section>
        </div>
      </div>

      {pics.node}

      {sheet === 'hours' ? (
        <Modal title="Office hours" sub="Residents see this on your page." onClose={() => setSheet(null)} keepOpen={saving}>
          <form onSubmit={saveHours}>
            <input className="rp-input" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. Mon-Sat, 10-1" maxLength={60} aria-label="Office hours" autoFocus />
            <div className="rp-chips" style={{ margin: '12px 0 18px' }}>
              {HOURS_PRESETS.map((h) => <button key={h} type="button" className={`rp-chip ${hours === h ? 'on' : ''}`} onClick={() => setHours(h)}>{h}</button>)}
            </div>
            <button type="submit" className="rp-btn primary wide" disabled={saving}>{saving ? <Spinner size={16} /> : null} Save</button>
          </form>
        </Modal>
      ) : null}

      {sheet === 'team' ? (
        <Modal title="Add office staff" sub="They sign in with their own mobile number and an OTP." onClose={() => setSheet(null)} keepOpen={saving || !!member.name.trim() || !!member.phone}>
          <form onSubmit={addMember}>
            <label className="rp-label" htmlFor="rp-m-name">Name</label>
            <input id="rp-m-name" className="rp-input" value={member.name} onChange={(e) => setMember((m) => ({ ...m, name: e.target.value }))} maxLength={60} autoFocus />
            <label className="rp-label" htmlFor="rp-m-phone">Mobile number</label>
            <input id="rp-m-phone" className="rp-input" type="tel" inputMode="numeric" value={member.phone} onChange={(e) => setMember((m) => ({ ...m, phone: e.target.value.replace(/\D/g, '').slice(-10) }))} placeholder="10-digit mobile number" />
            <div className="rp-label">What can they do?</div>
            <div className="rp-chips" style={{ marginBottom: 18 }}>
              {(['assistant', 'office'] as const).map((a) => (
                <button key={a} type="button" className={`rp-chip ${member.access === a ? 'on' : ''}`} aria-pressed={member.access === a} onClick={() => setMember((m) => ({ ...m, access: a }))}>{ACCESS_LABEL[a]}</button>
              ))}
            </div>
            <button type="submit" className="rp-btn primary wide" disabled={!memberOk || saving}>{saving ? <Spinner size={16} /> : null} Add</button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
