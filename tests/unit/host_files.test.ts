import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, symlink, chmod, realpath, writeFile, truncate, link, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apiRouter } from '../../src/server/routes';
import { resetOwnerActionSessionsForTests } from '../../src/server/kingdomAction';

const secret = 'test-local-files-owner-access-secret-over-32-characters';
const oldRoot = process.env.CENTIPEDE_FILES_ROOT;
const oldToken = process.env.KINGDOM_API_TOKEN;
const oldURL = process.env.KINGDOM_API_URL;
let root = '';
let session = '';
const request = (action: string, body: object, local = true, token = session) =>
  apiRouter.handleRequest({ path: `/api/v1/host-files/${action}`, method: 'POST',
    body, isLocalAdmin: local, headers: { 'x-centipede-owner-intent':'1', 'x-centipede-action-session': token } });
beforeEach(async () => {
  resetOwnerActionSessionsForTests();
  // Windows hosted runners can expose TEMP through an 8.3 alias. Use the real
  // path so this fixture exercises ACL enforcement, not alias rejection.
  root = await realpath(await mkdtemp(join(tmpdir(), 'centipede-files-test-')));
  if (process.platform === 'win32') {
    // A Windows temp directory normally inherits Users/Everyone read rights.
    // Create the explicitly private ACL an installer must set on its workspace.
    const script = `$ErrorActionPreference='Stop'; $p=$env:CENTIPEDE_ACL_TEST_ROOT; $a=[System.IO.Directory]::GetAccessControl($p); $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; $a.SetAccessRuleProtection($true,$false); $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $a.AddAccessRule($rule); [System.IO.Directory]::SetAccessControl($p,$a)`;
    execFileSync(join(process.env.SystemRoot || 'C:\\\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, CENTIPEDE_ACL_TEST_ROOT: root },
        windowsHide: true, timeout: 10_000 });
  }
  process.env.CENTIPEDE_FILES_ROOT = root;
  process.env.KINGDOM_API_URL = 'http://127.0.0.1:8000';
  process.env.KINGDOM_API_TOKEN = secret;
  const login = await apiRouter.handleRequest({ path:'/api/v1/kingdom/actions/unlock', method:'POST', isLocalAdmin:true,
    body:{ ownerCode: secret }, headers:{ 'x-centipede-owner-intent':'1' } });
  expect(login.status).toBe(200);
  session = login.data.sessionToken;
}, 30_000); // Allow bounded Windows ACL setup to finish before assertions.
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  if (oldRoot === undefined) delete process.env.CENTIPEDE_FILES_ROOT; else process.env.CENTIPEDE_FILES_ROOT = oldRoot;
  if (oldToken === undefined) delete process.env.KINGDOM_API_TOKEN; else process.env.KINGDOM_API_TOKEN = oldToken;
  if (oldURL === undefined) delete process.env.KINGDOM_API_URL; else process.env.KINGDOM_API_URL = oldURL;
}, 30_000);

describe('Centipede local Files security', () => {
  it('rejects a workspace writable by untrusted local users', async () => {
    if (process.platform === 'win32') {
      const script = `$ErrorActionPreference='Stop'; $p=$env:CENTIPEDE_ACL_TEST_ROOT; $a=[System.IO.Directory]::GetAccessControl($p); $sid=[System.Security.Principal.SecurityIdentifier]::new('S-1-1-0'); $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'Write','Allow'); $a.AddAccessRule($rule); [System.IO.Directory]::SetAccessControl($p,$a)`;
      execFileSync(join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'), ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
        { env: { SystemRoot:process.env.SystemRoot, WINDIR:process.env.WINDIR, CENTIPEDE_ACL_TEST_ROOT: root }, windowsHide: true, timeout:10_000 });
    } else await chmod(root, 0o777);
    expect((await request('list',{directory:''})).status).toBe(503);
  }, 30_000);
  it('rejects a Windows workspace readable by Everyone even without write rights', async () => {
    if (process.platform !== 'win32') return;
    const script = `$ErrorActionPreference='Stop'; $p=$env:CENTIPEDE_ACL_TEST_ROOT; $a=[System.IO.Directory]::GetAccessControl($p); $sid=[System.Security.Principal.SecurityIdentifier]::new('S-1-1-0'); $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'Read','Allow'); $a.AddAccessRule($rule); [System.IO.Directory]::SetAccessControl($p,$a)`;
    execFileSync(join(process.env.SystemRoot || 'C:\\\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script,'utf16le').toString('base64')],
      { env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, CENTIPEDE_ACL_TEST_ROOT: root },
        windowsHide: true, timeout: 10_000 });
    expect((await request('list', {directory: ''})).status).toBe(503);
  }, 30_000);
  it('rejects group/other-readable POSIX workspace roots, not only writable ones', async () => {
    if (process.platform === 'win32') return; // Windows requires its ACL-specific checker.
    for (const mode of [0o755, 0o750, 0o705, 0o644]) {
      await chmod(root, mode);
      expect((await request('list', {directory: ''})).status).toBe(503);
    }
    await chmod(root, 0o700);
    expect((await request('list', {directory: ''})).status).toBe(200);
  }, 30_000);
  it('persists and reads a real on-disk text file', async () => {
    expect((await request('list',{directory:''})).data.entries).toEqual([]);
    expect((await request('mkdir',{directory:'',name:'Projects'})).status).toBe(201);
    expect((await request('create',{directory:'Projects',name:'notes.txt',content:'real data'})).status).toBe(201);
    const files = await request('list',{directory:'Projects'});
    expect(files.data.entries[0].name).toBe('notes.txt');
    expect((await request('read',{path:'Projects/notes.txt'})).data.content).toBe('real data');
    expect(await readFile(join(root,'Projects','notes.txt'),'utf8')).toBe('real data');
  }, 30_000);
  it('copies real binary files without touching or overwriting the source', async () => {
    const source = Buffer.from([0, 1, 255, 2, 3, 42]);
    await writeFile(join(root, 'photo.bin'), source);
    const copied = await request('copy', { path: 'photo.bin', directory: '', name: 'photo-copy.bin' });
    expect(copied.status).toBe(201);
    expect(copied.data).toMatchObject({ copied: true, source: 'photo.bin', path: 'photo-copy.bin', size: 6 });
    expect(await readFile(join(root, 'photo-copy.bin'))).toEqual(source);
    expect(await readFile(join(root, 'photo.bin'))).toEqual(source);
    expect((await request('copy', { path: 'photo.bin', directory: '', name: 'photo-copy.bin' })).status).toBe(409);
    expect(await readFile(join(root, 'photo-copy.bin'))).toEqual(source);
  }, 30_000);

  it('copies into approved nested folders but rejects traversal, symlinks and oversized files', async () => {
    await writeFile(join(root, 'notes.txt'), 'copied notes');
    expect((await request('mkdir', { directory: '', name: 'Documents' })).status).toBe(201);
    const copied = await request('copy', { path: 'notes.txt', directory: 'Documents', name: 'backup.txt' });
    expect(copied.status).toBe(201);
    expect(await readFile(join(root, 'Documents', 'backup.txt'), 'utf8')).toBe('copied notes');
    for (const candidate of [
      { path: '../notes.txt', directory: '', name: 'escape.txt' },
      { path: 'notes.txt', directory: '../', name: 'escape.txt' },
      { path: 'notes.txt', directory: '', name: '.hidden' },
      { path: 'notes.txt', directory: '', name: 'Documents/backup.txt' },
    ]) expect((await request('copy', candidate)).status).toBe(422);
    await symlink(tmpdir(), join(root, 'escape-dir'), process.platform === 'win32' ? 'junction' : undefined);
    expect((await request('copy', { path: 'notes.txt', directory: 'escape-dir', name: 'secret.txt' })).status).toBe(403);
    expect((await request('copy', { path: 'escape-dir/anything', directory: '', name: 'test.txt' })).status).toBe(403);
    await writeFile(join(root, 'big.bin'), '0');
    await truncate(join(root, 'big.bin'), 32 * 1024 * 1024 + 1);
    expect((await request('copy', { path: 'big.bin', directory: '', name: 'not-copied.bin' })).status).toBe(413);
    expect((await request('list', { directory: '' })).data.entries.some((entry: any) => entry.name === 'not-copied.bin')).toBe(false);
  }, 30_000);

  it('blocks remote clients, missing sessions, wrong method and owner intent', async () => {
    expect((await request('list',{directory:''}, false)).status).toBe(403);
    expect((await request('list',{directory:''}, true, '')).status).toBe(401);
    expect((await apiRouter.handleRequest({path:'/api/v1/host-files/list',method:'GET',isLocalAdmin:true})).status).toBe(405);
    expect((await apiRouter.handleRequest({path:'/api/v1/host-files/list',method:'POST',isLocalAdmin:true,headers:{'x-centipede-action-session':session},body:{directory:''}})).status).toBe(401);
  }, 30_000);
  it('denies traversal and symbolic links, including linked parent folders', async () => {
    for (const path of ['../outside','/etc','a/../../secret','.hidden','x\\..\\secret'])
      expect((await request('list',{directory:path})).status).toBe(422);
    await symlink(tmpdir(), join(root, 'escape'), process.platform === 'win32' ? 'junction' : undefined);
    expect((await request('list',{directory:'escape'})).status).toBe(403);
    expect((await request('read',{path:'escape/config'})).status).toBe(403);
  }, 30_000);
  it('never overwrites existing files and bounds content size', async () => {
    expect((await request('create',{directory:'',name:'safe.txt',content:'original'})).status).toBe(201);
    expect((await request('create',{directory:'',name:'safe.txt',content:'override'})).status).toBe(409);
    expect(await readFile(join(root,'safe.txt'),'utf8')).toBe('original');
    expect((await request('create',{directory:'',name:'huge.txt',content:'x'.repeat(128*1024+1)})).status).toBe(413);
  }, 30_000);
  it('publishes one complete text file under simultaneous same-name creation', async () => {
    const first = 'a'.repeat(12000);
    const second = 'b'.repeat(12000);
    const outcomes = await Promise.all([
      request('create', {directory:'',name:'race.txt',content:first}),
      request('create', {directory:'',name:'race.txt',content:second}),
    ]);
    expect(outcomes.map(x=>x.status).sort()).toEqual([201,409]);
    expect(await readFile(join(root,'race.txt'),'utf8')).toBe(outcomes[0].status===201?first:second);
    expect((await readdir(root)).sort()).toEqual(['race.txt']);
  }, 30_000);
  it('rejects reserved device paths and nonportable file names before disk access', async () => {
    for (const name of ['CON','nul.txt','COM1','LPT9.log','COM¹.txt','bad?.txt','bad*.txt','bad|name','bad"name','bad<name']) {
      expect((await request('create',{directory:'',name,content:'data'})).status).toBe(422);
      expect((await request('mkdir',{directory:'',name})).status).toBe(422);
    }
    expect(await readdir(root)).toEqual([]);
  }, 30_000);
  it('refuses reading or copying multiply linked files with uncertain provenance', async () => {
    await writeFile(join(root,'original.txt'),'private fixture');
    await link(join(root,'original.txt'),join(root,'alias.txt'));
    expect((await request('read',{path:'alias.txt'})).status).toBe(403);
    expect((await request('copy',{path:'alias.txt',directory:'',name:'copy.txt'})).status).toBe(403);
    expect((await readdir(root)).sort()).toEqual(['alias.txt','original.txt']);
  }, 30_000);
  it('revokes Files access immediately after owner locks', async () => {
    expect((await apiRouter.handleRequest({path:'/api/v1/kingdom/actions/lock',method:'POST',isLocalAdmin:true,
      headers:{'x-centipede-owner-intent':'1','x-centipede-action-session':session},body:{}})).status).toBe(200);
    expect((await request('list',{directory:''})).status).toBe(401);
    expect((await request('copy', { path: 'existing.txt', directory: '', name: 'copy.txt' })).status).toBe(401);
  }, 30_000);
});
