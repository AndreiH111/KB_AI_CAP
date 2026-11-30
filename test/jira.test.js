const test = require('node:test');
const assert = require('node:assert');
const { signState, verifyState, seal, unseal } = require('../srv/handlers/jira.js');

test('state only verifies for the same user before it expires, and returns its client id', () => {
    const state = signState('alice', 'client-1', 'secret', 0);
    assert.equal(verifyState(state, 'alice', 'secret', 1000), 'client-1');
    assert.equal(verifyState(state, 'bob', 'secret', 1000), undefined);
    assert.equal(verifyState(state, 'alice', 'other-secret', 1000), undefined);
    assert.equal(verifyState(state, 'alice', 'secret', 11 * 60 * 1000), undefined);
    assert.equal(verifyState(`e${state}`, 'alice', 'secret', 1000), undefined);
    assert.equal(verifyState(undefined, 'alice', 'secret', 1000), undefined);
});

test('sealed tokens round-trip and reject tampering or another key', () => {
    const tokens = { access_token: 'a', refresh_token: 'r' };
    const sealed = seal(tokens, 'secret');
    assert.deepStrictEqual(unseal(sealed, 'secret'), tokens);
    assert.throws(() => unseal(sealed, 'other-secret'));
    const tampered = Buffer.from(sealed, 'base64');
    tampered[tampered.length - 1] ^= 1;
    assert.throws(() => unseal(tampered.toString('base64'), 'secret'));
});
