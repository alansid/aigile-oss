import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADM_GROUPS,
  canOpenAdminSection,
  formatRemainingTime,
  resolveAdminSection,
  validateProjectSlug,
} from './logic.ts';

describe('admin logic', () => {
  it('checks section permissions for admin vs project lead', () => {
    const adminOpts = {
      isAdmin: true,
      leadCount: 0,
      workspaceAdmin: true,
      canCreateWorkspace: true,
      secondaryWorkspace: false,
    };
    assert.equal(canOpenAdminSection('platform', adminOpts), true);
    assert.equal(canOpenAdminSection('audit', adminOpts), true);

    const leadOpts = {
      isAdmin: false,
      leadCount: 1,
      workspaceAdmin: false,
      canCreateWorkspace: false,
      secondaryWorkspace: false,
    };
    assert.equal(canOpenAdminSection('members', leadOpts), true);
    assert.equal(canOpenAdminSection('projects', leadOpts), true);
    assert.equal(canOpenAdminSection('audit', leadOpts), false);
    assert.equal(resolveAdminSection('audit', leadOpts), 'members');
    assert.equal(canOpenAdminSection('roster', adminOpts), true);
    assert.equal(canOpenAdminSection('roster', leadOpts), false);
    assert.equal(canOpenAdminSection('roster', { ...leadOpts, secondaryWorkspace: true }), true);
  });

  it('puts skills under People: leads may open it, members may not', () => {
    const base = {
      isAdmin: false,
      workspaceAdmin: false,
      canCreateWorkspace: false,
      secondaryWorkspace: false,
    };
    assert.ok(ADM_GROUPS.find(g => g.group === 'people')!.keys.includes('skills'));
    assert.equal(canOpenAdminSection('skills', { ...base, leadCount: 1 }), true);
    assert.equal(canOpenAdminSection('skills', { ...base, leadCount: 0 }), false);
  });

  it('validates project slugs', () => {
    assert.deepEqual(validateProjectSlug(''), { ok: true, slug: '' });
    assert.deepEqual(validateProjectSlug('My-App1'), { ok: true, slug: 'my-app1' });
    assert.equal(validateProjectSlug('a').ok, false);
    assert.equal(validateProjectSlug('1abc').ok, false);
    assert.equal(validateProjectSlug('abc-').ok, false);
  });

  it('formats remaining recovery time', () => {
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    const future = new Date(base + (2 * 1440 + 3 * 60 + 15) * 60000).toISOString();
    assert.deepEqual(formatRemainingTime(future, base), {
      expired: false,
      days: 2,
      hours: 3,
      minutes: 15,
    });
    assert.equal(formatRemainingTime(new Date(base - 1000).toISOString(), base).expired, true);
  });
});
