import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from './config.js';

test('defaults with no knob set', () => {
  assert.deepEqual(readConfig({}, '/u'), { home: '/u/.sub-human', invite: 'iroh', port: 0, off: [], problems: [] });
});

test('the Invite through setting picks the invite; SUB_HUMAN_INVITE comes before it, and a setting it can\'t be is the default (R29d)', () => {
  assert.equal(readConfig({ SUB_HUMAN_INVITE_SETTING: 'tailnet' }, '/u').invite, 'tailnet');
  assert.equal(readConfig({ SUB_HUMAN_INVITE_SETTING: 'tailnet', SUB_HUMAN_INVITE: 'ssh' }, '/u').invite, 'ssh');
  assert.equal(readConfig({ SUB_HUMAN_INVITE_SETTING: 'pigeon' }, '/u').invite, 'iroh');
  assert.deepEqual(readConfig({ SUB_HUMAN_INVITE_SETTING: 'public', SUB_HUMAN_INVITE: 'pigeon' }, '/u').problems, ['SUB_HUMAN_INVITE=pigeon is not iroh, public, tailnet or ssh; public is used']);
});

test('each of the six knobs is read', () => {
  assert.deepEqual(readConfig({
    SUB_HUMAN_HOME: '/h', SUB_HUMAN_NAME: 'alice', SUB_HUMAN_INVITE: 'ssh', SUB_HUMAN_SSH_ADDR: 'me@devbox',
    SUB_HUMAN_PORT: '7466', SUB_HUMAN_CC_OFF: 'wake, tasks-bridge',
  }, '/u'), { home: '/h', name: 'alice', invite: 'ssh', sshAddr: 'me@devbox', port: 7466, off: ['wake', 'tasks-bridge'], problems: [] });
});

test('a value a knob can\'t take keeps the default and is a problem for doctor; blank is unset', () => {
  const c = readConfig({ SUB_HUMAN_INVITE: 'pigeon', SUB_HUMAN_PORT: '70000', SUB_HUMAN_CC_OFF: 'wake,nope,core', SUB_HUMAN_NAME: ' ', SUB_HUMAN_HOME: '' }, '/u');
  assert.equal(c.home, '/u/.sub-human');
  assert.equal(c.invite, 'iroh');
  assert.equal(c.port, 0);
  assert.deepEqual(c.off, ['wake']);
  assert.equal(c.name, undefined);
  assert.deepEqual(c.problems, [
    'SUB_HUMAN_INVITE=pigeon is not iroh, public, tailnet or ssh; iroh is used',
    'SUB_HUMAN_PORT=70000 is not a port; one is picked',
    'SUB_HUMAN_CC_OFF names nope; only wake, messages, tasks-bridge, invite-band can be turned off',
    'SUB_HUMAN_CC_OFF names core; only wake, messages, tasks-bridge, invite-band can be turned off',
  ]);
});
