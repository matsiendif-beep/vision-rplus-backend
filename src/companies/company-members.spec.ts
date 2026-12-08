import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReadOnlyAllowed } from '../common/guards/company-access.guard';
import { invitationEmail, signupInvitationEmail } from './member-emails';

test('un membre en lecture seule peut consulter, exporter et quitter, mais pas modifier', () => {
  assert.ok(isReadOnlyAllowed('GET', '/companies/c1/fiscal-years/f1/dsf.xlsx'));
  assert.ok(isReadOnlyAllowed('POST', '/companies/c1/dsf/generate'));
  assert.ok(isReadOnlyAllowed('DELETE', '/companies/c1/members/m1'));
  assert.ok(!isReadOnlyAllowed('POST', '/companies/c1/entries'));
  assert.ok(!isReadOnlyAllowed('PATCH', '/companies/c1'));
  assert.ok(!isReadOnlyAllowed('DELETE', '/companies/c1/entries/e1'));
  assert.ok(!isReadOnlyAllowed('POST', '/companies/c1/members'));
});

test('les emails d\'invitation échappent les noms et contiennent le lien', () => {
  const m = invitationEmail({ firstName: 'Awa', inviter: 'Cabinet <X>', company: 'Akanda & Fils', role: 'lecture', url: 'https://www.visionrplus.com/settings?tab=invitations' });
  assert.ok(m.html.includes('Cabinet &lt;X&gt;') && m.html.includes('Akanda &amp; Fils'));
  assert.ok(m.html.includes('lecture seule') && m.text.includes('/settings?tab=invitations'));
  const s = signupInvitationEmail({ inviter: 'Awa', company: 'Akanda', url: 'https://www.visionrplus.com/auth/register' });
  assert.ok(s.html.includes('/auth/register') && s.subject.includes('Awa'));
});
