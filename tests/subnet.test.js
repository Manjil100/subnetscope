// Run with: node tests/subnet.test.js
const assert = require('assert');
const S = require('../js/subnet.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \u2713 ' + name);
  } catch (err) {
    console.error('  \u2717 ' + name + '\n    ' + err.message);
    process.exitCode = 1;
  }
}

const ip = S.parseIp;
const str = S.ipToString;

console.log('Parsing');
test('parses dotted IPv4', () => assert.strictEqual(ip('192.168.1.1'), 3232235777));
test('rejects octet > 255', () => assert.strictEqual(ip('192.168.1.256'), null));
test('rejects short address', () => assert.strictEqual(ip('10.0.1'), null));
test('rejects letters', () => assert.strictEqual(ip('10.a.0.1'), null));
test('round-trips 255.255.255.255', () => assert.strictEqual(str(ip('255.255.255.255')), '255.255.255.255'));
test('CIDR input', () => {
  const r = S.parseInput('192.168.10.0/26');
  assert.ok(r.ok);
  assert.strictEqual(r.prefix, 26);
});
test('mask input with space', () => assert.strictEqual(S.parseInput('10.0.0.5 255.255.252.0').prefix, 22));
test('mask input with slash', () => assert.strictEqual(S.parseInput('10.0.0.5/255.255.255.128').prefix, 25));
test('rejects non-contiguous mask', () => assert.ok(!S.parseInput('10.0.0.5 255.0.255.0').ok));
test('rejects /33', () => assert.ok(!S.parseInput('10.0.0.5/33').ok));
test('bare IP assumes classful prefix', () => {
  const r = S.parseInput('172.20.1.1');
  assert.strictEqual(r.prefix, 16);
  assert.ok(r.assumed);
});

console.log('Masks');
test('/0 mask', () => assert.strictEqual(S.prefixToMask(0), 0));
test('/24 mask', () => assert.strictEqual(str(S.prefixToMask(24)), '255.255.255.0'));
test('/27 mask', () => assert.strictEqual(str(S.prefixToMask(27)), '255.255.255.224'));
test('/32 mask', () => assert.strictEqual(str(S.prefixToMask(32)), '255.255.255.255'));
test('every prefix round-trips', () => {
  for (let p = 0; p <= 32; p++) assert.strictEqual(S.maskToPrefix(S.prefixToMask(p)), p);
});

console.log('Calculation');
test('192.168.10.0/26', () => {
  const r = S.calculate(ip('192.168.10.0'), 26);
  assert.strictEqual(str(r.network), '192.168.10.0');
  assert.strictEqual(str(r.broadcast), '192.168.10.63');
  assert.strictEqual(str(r.firstHost), '192.168.10.1');
  assert.strictEqual(str(r.lastHost), '192.168.10.62');
  assert.strictEqual(r.usable, 62);
  assert.strictEqual(str(r.wildcard), '0.0.0.63');
  assert.strictEqual(r.role, 'network');
});
test('172.16.5.130/27 (host inside a subnet)', () => {
  const r = S.calculate(ip('172.16.5.130'), 27);
  assert.strictEqual(str(r.network), '172.16.5.128');
  assert.strictEqual(str(r.broadcast), '172.16.5.159');
  assert.strictEqual(r.usable, 30);
  assert.strictEqual(r.role, 'host');
});
test('broadcast role detected', () => assert.strictEqual(S.calculate(ip('10.0.0.255'), 24).role, 'broadcast'));
test('10.0.0.0/8 has 16,777,214 hosts', () => assert.strictEqual(S.calculate(ip('10.1.2.3'), 8).usable, 16777214));
test('/31 point-to-point has 2 usable', () => {
  const r = S.calculate(ip('10.1.1.0'), 31);
  assert.strictEqual(r.usable, 2);
  assert.strictEqual(str(r.firstHost), '10.1.1.0');
  assert.strictEqual(str(r.lastHost), '10.1.1.1');
});
test('/32 single host', () => assert.strictEqual(S.calculate(ip('8.8.8.8'), 32).usable, 1));
test('/0 covers everything', () => {
  const r = S.calculate(ip('1.2.3.4'), 0);
  assert.strictEqual(str(r.network), '0.0.0.0');
  assert.strictEqual(str(r.broadcast), '255.255.255.255');
  assert.strictEqual(r.total, 4294967296);
});
test('high addresses stay unsigned', () => {
  const r = S.calculate(ip('255.255.255.200'), 25);
  assert.strictEqual(str(r.network), '255.255.255.128');
  assert.ok(r.network > 0);
});

console.log('Address types');
test('192.168.x is private', () => assert.strictEqual(S.addressType(ip('192.168.1.1')).kind, 'private'));
test('172.31.x is private, 172.32.x is public', () => {
  assert.strictEqual(S.addressType(ip('172.31.255.1')).kind, 'private');
  assert.strictEqual(S.addressType(ip('172.32.0.1')).kind, 'public');
});
test('100.64.x is CGNAT', () => assert.match(S.addressType(ip('100.100.1.1')).label, /CGNAT/));
test('127.0.0.1 is loopback', () => assert.strictEqual(S.addressType(ip('127.0.0.1')).label, 'Loopback'));
test('8.8.8.8 is public', () => assert.strictEqual(S.addressType(ip('8.8.8.8')).kind, 'public'));
test('255.255.255.255 is limited broadcast', () =>
  assert.strictEqual(S.addressType(ip('255.255.255.255')).label, 'Limited broadcast'));
test('class detection', () => {
  assert.strictEqual(S.ipClass(ip('10.0.0.1')), 'A');
  assert.strictEqual(S.ipClass(ip('150.0.0.1')), 'B');
  assert.strictEqual(S.ipClass(ip('200.0.0.1')), 'C');
});

console.log('Splitting');
test('/24 into /26 gives 4 subnets', () => {
  const r = S.split(ip('192.168.1.0'), 24, 26);
  assert.strictEqual(r.count, 4);
  assert.deepStrictEqual(r.subnets.map((s) => s.cidr),
    ['192.168.1.0/26', '192.168.1.64/26', '192.168.1.128/26', '192.168.1.192/26']);
});
test('split truncates big results', () => {
  const r = S.split(ip('10.0.0.0'), 8, 30, 100);
  assert.strictEqual(r.subnets.length, 100);
  assert.ok(r.truncated);
});

console.log('Range to CIDR');
test('192.168.1.64 - 192.168.1.255', () => {
  const r = S.rangeToCidrs(ip('192.168.1.64'), ip('192.168.1.255'));
  assert.deepStrictEqual(r.map((b) => b.cidr), ['192.168.1.64/26', '192.168.1.128/25']);
});
test('odd range', () => {
  const r = S.rangeToCidrs(ip('10.0.0.5'), ip('10.0.0.10'));
  assert.deepStrictEqual(r.map((b) => b.cidr), ['10.0.0.5/32', '10.0.0.6/31', '10.0.0.8/31', '10.0.0.10/32']);
});

console.log('VLSM');
test('prefix for host counts', () => {
  assert.strictEqual(S.prefixForHosts(2), 30);
  assert.strictEqual(S.prefixForHosts(30), 27);
  assert.strictEqual(S.prefixForHosts(31), 26);
  assert.strictEqual(S.prefixForHosts(62), 26);
  assert.strictEqual(S.prefixForHosts(63), 25);
  assert.strictEqual(S.prefixForHosts(2, true), 31);
});
test('classic textbook VLSM in 192.168.1.0/24', () => {
  const r = S.vlsm(ip('192.168.1.0'), 24, [
    { name: 'WAN', hosts: 2 },
    { name: 'Sales', hosts: 50 },
    { name: 'Admin', hosts: 20 },
    { name: 'IT', hosts: 10 },
  ]);
  assert.ok(r.ok, r.errors.join());
  assert.deepStrictEqual(r.allocations.map((a) => `${a.name} ${a.cidr}`), [
    'Sales 192.168.1.0/26',
    'Admin 192.168.1.64/27',
    'IT 192.168.1.96/28',
    'WAN 192.168.1.112/30',
  ]);
  assert.deepStrictEqual(r.free.map((f) => f.cidr), ['192.168.1.116/30', '192.168.1.120/29', '192.168.1.128/25']);
  assert.strictEqual(r.used, 116);
});
test('VLSM reports when it does not fit', () => {
  const r = S.vlsm(ip('192.168.1.0'), 26, [{ name: 'Big', hosts: 100 }]);
  assert.ok(!r.ok);
  assert.match(r.errors[0], /only has 64/);
});
test('VLSM rejects bad host counts', () => {
  const r = S.vlsm(ip('10.0.0.0'), 24, [{ name: 'X', hosts: 0 }]);
  assert.ok(!r.ok);
});
test('VLSM allocations never overlap', () => {
  const r = S.vlsm(ip('10.10.0.0'), 16, [
    { hosts: 1000 }, { hosts: 3 }, { hosts: 500 }, { hosts: 120 }, { hosts: 2 }, { hosts: 60 }, { hosts: 2000 },
  ]);
  assert.ok(r.ok);
  const sorted = [...r.allocations].sort((a, b) => a.network - b.network);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].network > sorted[i - 1].broadcast);
  for (const a of r.allocations) assert.strictEqual(a.network % a.total, 0, 'block must be aligned');
});

console.log(`\n${passed} tests passed${process.exitCode ? ' — some FAILED' : ''}`);
