// Each way to connect, chosen by the daemon itself (net/pathways/strategies.ts): no dial or forward is handed in here,
// only an environment whose `ssh` and `tailscale` are the fakes and whose proxy is a closed port. iroh's own are in
// iroh.node-test.ts, which hands in an endpoint alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN } from '../support/daemon.js';
import { CODE, hostRoom, joinBob, twoHomes } from '../support/two-homes.js';

const PATH = [path.join(PLUGIN, 'test', 'fixtures', 'bin'), path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter);
const scratch = (): Promise<string> => fs.mkdtemp(path.join(process.env.SUB_HUMAN_HOME ?? '', 'bin-'));
const forwards = async (home: string): Promise<unknown> => {
  const kept: unknown = JSON.parse(await fs.readFile(path.join(home, 'host.json'), 'utf8'));
  return Reflect.get(kept ?? {}, 'forwards');
};

test('an ssh invite is dialled by ssh, names this machine\'s ssh address, and keeps no forward (R29, R29b)', async t => {
  const env = { ...process.env, PATH, FAKE_SSH_LOG: path.join(await scratch(), 'ssh.log') };
  const h = await twoHomes(t, { dial: null, joinOpts: { env }, hostOpts: { sshAddr: 'jess@devbox:2222' } });
  const { line } = await joinBob(h, 'ssh');
  assert.match(line, new RegExp(`^ssh://jess@devbox:2222/${CODE}\\?port=\\d+#`));
  assert.match(await fs.readFile(env.FAKE_SSH_LOG, 'utf8'), /"-p","2222","-l","jess","--","devbox"/);
  assert.deepEqual(await forwards(h.host.home), []);
});

test('an ssh address that isn\'t one is said, and no line is made (R29b)', async t => {
  const h = await twoHomes(t, { hostOpts: { sshAddr: '-oProxyCommand=x' } });
  await hostRoom(h);
  const r = await h.host.call({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via: 'ssh' });
  assert.equal(r.ok ? '' : r.error, '"-oProxyCommand=x" is not an ssh address. Set SUB_HUMAN_SSH_ADDR to [user@]host');
});

test('public and tailnet invites are published by Funnel and by Serve, each forward kept once, and dialled over https (R29, R29a)', async t => {
  const dir = await scratch();
  const env = { PATH, FAKE_TS_LOG: path.join(dir, 'ts.log'), FAKE_TS_STATE: path.join(dir, 'serve.json') };
  await fs.writeFile(env.FAKE_TS_STATE, '{}');
  const h = await twoHomes(t, { hostOpts: { env }, dial: null, joinOpts: { env: { HTTPS_PROXY: 'http://127.0.0.1:1' } } });
  await hostRoom(h);
  const invite = async (via: 'public' | 'tailnet'): Promise<string> => (await h.host.ok({ op: 'invite', code: CODE, from: 'alice', name: 'bob', via })).line;
  const line = await invite('public');
  assert.match(line, new RegExp(`^https://node\\.tail1234\\.ts\\.net/${CODE}#`));
  assert.match(await invite('tailnet'), new RegExp(`^https://node\\.tail1234\\.ts\\.net:8443/${CODE}#`));
  await invite('public');
  assert.deepEqual(await forwards(h.host.home), ['public', 'tailnet']);
  const ran = await fs.readFile(env.FAKE_TS_LOG, 'utf8');
  assert.match(ran, /"funnel","--bg","--tls-terminated-tcp=443"/);
  assert.match(ran, /"serve","--bg","--tls-terminated-tcp=8443"/);
  const r = await h.joiner.call({ op: 'dial', line, name: 'bob' });
  assert.match(r.ok ? '' : r.error, /^the room's host could not be reached \(could not reach the proxy: .*\); nothing was sent$/);
});
