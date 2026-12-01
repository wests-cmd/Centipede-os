import { describe, expect, it } from 'vitest';
import { appendBoundedOutput, cgroupAvailableBytes, parseProcessRssKiB, parseMemAvailableBytes } from '../../src/server/localInferenceBounds';

describe('bounded local inference', () => {
  it('parses one finite positive Linux MemAvailable sample for host telemetry and inference', () => {
    expect(parseMemAvailableBytes('MemTotal: 4096000 kB\\nMemAvailable:\\t2048000 kB\\n')).toBe(2048000 * 1024);
    for (const meminfo of [
      '', 'MemTotal: 4096000 kB', 'MemAvailable: 0 kB', 'MemAvailable: -1 kB',
      'MemAvailable: 9007199254740992 kB', 'MemAvailable: 1 MB',
      'MemAvailable: 100 kB\\nMemAvailable: 200 kB',
      'MemAvailable: 100 kB\\nMemAvailable: invalid',
    ]) {
      expect(parseMemAvailableBytes(meminfo)).toBeNull();
    }
  });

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
