const pool = require('../db.cjs');

class InteractionError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function validId(id) {
    return typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

function unavailable() {
    return new InteractionError(404, 'Об’єкт недоступний або не знайдений.');
}

function jsonBody(req) {
    if (!req.is('application/json')) throw new InteractionError(415, 'Надішли дані у форматі JSON.');
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new InteractionError(400, 'Перевір дані запиту.');
    }
    return req.body;
}

async function transaction(work) {
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const result = await work(db);
        await db.query('COMMIT');
        return result;
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    } finally {
        db.release();
    }
}

// Для житлових операцій спочатку блокуємо оголошення, потім пару.
async function lockPair(db, a, b) {
    await db.query('SELECT id FROM users WHERE id IN ($1, $2) ORDER BY id FOR NO KEY UPDATE', [a, b]);
}

async function lockListing(db, id) {
    const { rows: [listing] } = await db.query('SELECT user_id FROM housing_listings WHERE id = $1 FOR UPDATE', [id]);
    if (!listing) throw unavailable();
    return listing.user_id;
}

function handleInteractionError(error, req, res, next) {
    if (error instanceof InteractionError) return res.status(error.status).json({ error: error.message });
    next(error);
}

module.exports = { InteractionError, validId, unavailable, jsonBody, transaction, lockPair, lockListing, handleInteractionError };
