// Add a staff member, or change / remove one (partner admins only)
import React, { useState } from 'react';
import { ACCESS, Access, TeamMember, accessLevels, partnerApi } from './api';
import { usePartner } from './store';
import { Choices, Sheet, SheetInput } from './ui';

const REMOVE = 'Remove from team';

export default function TeamSheet({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const { biz, refresh, showToast, showError } = usePartner();
  const levels = accessLevels(biz.type);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [title, setTitle] = useState('');
  const [pick, setPick] = useState<string | null>(member ? ACCESS[member.access].label : null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const access = levels.find((a: Access) => ACCESS[a].label === pick);
    if (!member && !name.trim()) return showError({ message: 'Enter their name' });
    if (!member && !/^[6-9]\d{9}$/.test(phone)) return showError({ message: 'Enter a valid 10-digit mobile number' });
    if (!access && pick !== REMOVE) return showError({ message: 'Choose what they can do' });
    setBusy(true);
    try {
      const team = `/${biz.id}/team`;
      if (!member) {
        await partnerApi('post', team, { name: name.trim(), phone, title: title.trim(), access });
        showToast(`${name.trim()} added. They can log in with this number.`);
      } else if (pick === REMOVE) {
        await partnerApi('delete', `${team}/${member.id}`);
        showToast(`${member.name} removed from the team`);
      } else {
        await partnerApi('put', `${team}/${member.id}`, { access });
        showToast(`${member.name} updated`);
      }
      refresh();
      onClose();
    } catch (e) {
      showError(e);
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={member ? member.name : 'Add staff member'}
      sub={member ? 'Choose what they can do.' : 'They log in with their mobile number. Choose what they can do.'}
      cta={!member ? 'Add to team' : pick === REMOVE ? REMOVE : 'Save'}
      ctaColor={pick === REMOVE ? '#C2311E' : undefined}
      busy={busy}
      onSubmit={submit}
      onClose={onClose}
    >
      {!member && (
        <>
          <SheetInput placeholder="Full name" value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" />
          <SheetInput placeholder="10-digit mobile number" value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={10} />
          <SheetInput placeholder="Job title, e.g. Front desk (optional)" value={title} onChangeText={setTitle} maxLength={40} autoCapitalize="sentences" />
        </>
      )}
      <Choices options={[...levels.map((a) => ACCESS[a].label), ...(member ? [REMOVE] : [])]} pick={pick} onPick={setPick} />
    </Sheet>
  );
}
