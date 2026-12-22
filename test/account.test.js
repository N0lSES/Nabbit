// Your Nabbit account: names, passwords (only a hash kept), the lock's waits, Soulseek's answers.
const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/system/account');

test('usernames and passwords', () => {
  assert.deepEqual(A.cleanUser('  matt  '), { user: 'matt' });
  assert.ok(A.cleanUser('').error);
  assert.ok(A.cleanUser('x'.repeat(31)).error);
  assert.ok(A.cleanUser('a\nb').error);
  assert.ok(A.checkPass('abc'));
  assert.equal(A.checkPass('abcd'), null);
});

test('the password is kept only as a hash, and checks', () => {
  const rec = A.hashPass('hunter22');
  assert.ok(!JSON.stringify(rec).includes('hunter22'));
  assert.equal(A.verifyPass('hunter22', rec), true);
  assert.equal(A.verifyPass('hunter23', rec), false);
  assert.equal(A.verifyPass('x', null), false);
  const n = A.normalize({ user: 'matt', pass: rec, lock: true, junk: 1 });
  assert.equal(n.lock, true);
  assert.equal(n.junk, undefined);
  assert.equal(A.verifyPass('hunter22', n.pass), true);
  assert.equal(A.normalize({ user: '' }), null);
});

test('waits after wrong passwords, and what Soulseek said', () => {
  assert.equal(A.lockDelay(2), 0);
  assert.equal(A.lockDelay(3), 2000);
  assert.equal(A.lockDelay(4), 4000);
  assert.equal(A.lockDelay(50), 300000);
  assert.equal(A.soulseekOutcome(new Error('Wrong password for that username.')).taken, true);
  assert.equal(A.soulseekOutcome(new Error("That username isn't allowed.")).bad, true);
  assert.equal(A.soulseekOutcome(new Error('ECONNREFUSED')).offline, true);
});
