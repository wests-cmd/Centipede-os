import { describe, expect, it } from 'vitest';
import { appendBoundedOutput, cgroupAvailableBytes, cgroupV2AncestorPaths, effectiveCgroupAvailableBytes, parseProcessRssKiB } from '../../src/server/localInferenceBounds';

describe('bounded local inference', () => {
  it('does not treat host memory as a container allocation', () => {
    expect(cgroupAvailableBytes(8 * 1024 ** 3, String(1024 ** 3), String(768 * 1024 ** 2))).toBe(256 * 1024 ** 2);
    expect(cgroupAvailableBytes(100, 'max\n', '')).toBe(100);
    expect(cgroupAvailableBytes(100, '500', '700')).toBe(0);
    expect(cgroupAvailableBytes(100, '500', '100')).toBe(100);
  });
  it('rejects unknown, malformed or overflowing finite limits', () => {
    for (const [limit, usage] of [['', '1'], ['1', ''], ['-1', '0'], ['500', '-1'],
        ['9007199254740999', '10'], ['1000', 'NaN']]) {
      expect(cgroupAvailableBytes(100, limit, usage)).toBeNull();
    }
    expect(cgroupAvailableBytes(null, 'max', '')).toBeNull();
    expect(cgroupAvailableBytes(Infinity, 'max', '')).toBeNull();
  });
  it('resolves the current cgroup v2 leaf and every visible ancestor', () => {
    const proc = '0::/system.slice/centipede.service\n';
    const mount = '29 23 0:26 / /sys/fs/cgroup rw,nosuid,nodev,noexec,relatime - cgroup2 cgroup rw\n';
    expect(cgroupV2AncestorPaths(proc, mount)).toEqual([
      '/sys/fs/cgroup/system.slice/centipede.service',
      '/sys/fs/cgroup/system.slice',
      '/sys/fs/cgroup',
    ]);
  });
  it('maps a mounted cgroup subtree and rejects unsupported or ambiguous layouts', () => {
    const subtree = '0::/containers/worker\n';
    const mount = '29 23 0:26 /containers /run/cgroup rw - cgroup2 cgroup rw\n';
    expect(cgroupV2AncestorPaths(subtree, mount)).toEqual([
      '/run/cgroup/worker', '/run/cgroup',
    ]);
    expect(cgroupV2AncestorPaths('5:memory:/system.slice/worker\n', mount)).toBeNull();
    expect(cgroupV2AncestorPaths('0::/containers/../host\n', mount)).toBeNull();
    expect(cgroupV2AncestorPaths(subtree, '')).toBeNull();
    expect(cgroupV2AncestorPaths('1:cpu:/user.slice\n', '')).toEqual([]);
    expect(cgroupV2AncestorPaths('', mount)).toBeNull();
    const ambiguous = mount + '30 23 0:27 /containers /other/cgroup rw - cgroup2 cgroup rw\n';
    expect(cgroupV2AncestorPaths(subtree, ambiguous)).toBeNull();
  });
  it('uses the tightest finite leaf or ancestor memory headroom', () => {
    const gib = 1024 ** 3;
    const mib = 1024 ** 2;
    expect(effectiveCgroupAvailableBytes(8 * gib, [
      { limit: String(4 * gib), usage: String(gib) },
      { limit: String(2 * gib), usage: String(1536 * mib) },
      { limit: 'max', usage: 'ignored' },
    ])).toBe(512 * mib);
    expect(effectiveCgroupAvailableBytes(8 * gib, [
      { limit: '2000', usage: 'malformed' },
    ])).toBeNull();
    expect(effectiveCgroupAvailableBytes(8 * gib, [
      { limit: 'max', usage: 'ignored' },
    ])).toBe(8 * gib);
  });
  it('requires exactly one finite positive child RSS measurement', () => {
    expect(parseProcessRssKiB('Name: llama\nVmRSS:\t12345 kB\n')).toBe(12345);
    for (const status of ['', 'Name: llama', 'VmRSS: 0 kB', 'VmRSS: -1 kB',
      'VmRSS: 9007199254740992 kB', 'VmRSS: 1 kB\nVmRSS: 2 kB',
      'VmRSS: 1 kB\nVmRSS: invalid']) {
      expect(parseProcessRssKiB(status)).toBeNull();
    }
  });
  it('never allocates beyond the response cap', () => {
    expect(appendBoundedOutput(Buffer.from('ab'), Buffer.from('cd'), 4)?.toString()).toBe('abcd');
    expect(appendBoundedOutput(Buffer.from('ab'), Buffer.alloc(100000), 4)).toBeNull();
    expect(appendBoundedOutput(Buffer.from('abcde'), Buffer.alloc(0), 4)).toBeNull();
  });
});
