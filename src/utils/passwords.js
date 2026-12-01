const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const keyLength = 64;

async function hashPassword(password) {
    const salt = randomBytes(16);
    const hash = await deriveKey(password, salt, keyLength);
    return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
    const parts = /^scrypt:([0-9a-f]{32}):([0-9a-f]{128})$/.exec(storedHash);
    if (!parts) return false;

    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = await deriveKey(password, salt, keyLength);
    return timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, verifyPassword };
