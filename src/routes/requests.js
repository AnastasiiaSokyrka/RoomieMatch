const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { findRoommates } = require('./roommates');
const { visibleHousing } = require('./housing');
const {
    InteractionError, validId, unavailable, jsonBody, transaction, lockListing, lockPair, handleInteractionError
} = require('../utils/interaction');

const types = {
    roommate: { table: 'roommate_requests', target: 'receiver_id', receiver: 'r.receiver_id', join: '' },
    housing: { table: 'housing_requests', target: 'listing_id', receiver: 'l.user_id',
        join: ' JOIN housing_listings l ON l.id = r.listing_id ' }
};
const duplicateConstraints = ['uq_roommate_requests_active', 'uq_housing_requests_active'];

async function assertVisible(type, sender, target, db) {
    const visible = type === 'roommate'
        ? (await findRoommates(sender, {}, target, db)).roommates
        : await visibleHousing(sender, [target], db);
    if (!visible.length) throw unavailable();
}

async function findRequest(db, config, id, actor, lock = false) {
    const { rows: [row] } = await db.query(
        'SELECT r.*, ' + config.receiver + ' AS recipient FROM ' + config.table + ' r ' + config.join
        + ' WHERE r.id = $1 AND (r.sender_id = $2 OR ' + config.receiver + ' = $2)' + (lock ? ' FOR UPDATE OF r' : ''),
        [id, actor]
    );
    if (!row) throw unavailable();
    return row;
}

function messageFrom(body) {
    if (!Object.keys(body).every(key => key === 'message')) throw new InteractionError(400, 'Надішли лише текст повідомлення.');
    const value = body.message;
    if (value == null) return null;
    if (typeof value !== 'string' || value.includes('\0') || Array.from(value.trim()).length > 2000) {
        throw new InteractionError(400, 'Повідомлення має містити до 2000 символів.');
    }
    return value.trim() || null;
}

async function listRequests(actor) {
    const selections = Object.entries(types).map(([kind, config]) => {
        const other = '(CASE WHEN r.sender_id = $1 THEN ' + config.receiver + ' ELSE r.sender_id END)';
        const unblocked = 'NOT EXISTS (SELECT 1 FROM blocked_users b WHERE '
            + '(b.blocker_id = $1 AND b.blocked_id = ' + other + ') OR (b.blocked_id = $1 AND b.blocker_id = ' + other + '))';
        const title = kind === 'housing'
            ? 'CASE WHEN l.user_id = $1 OR (l.status = \'active\' AND ' + unblocked + ') THEN l.title END'
            : 'NULL::text';
        return "SELECT '" + kind + "' AS kind, r.id, r.status, r.message, r.created_at, r.updated_at, r.conversation_id, "
            + '(r.sender_id = $1) AS outgoing, CASE WHEN ' + unblocked + ' THEN p.display_name END AS other_name, '
            + title + ' AS listing_title FROM ' + config.table + ' r ' + config.join
            + ' LEFT JOIN profiles p ON p.user_id = ' + other
            + ' WHERE r.sender_id = $1 OR ' + config.receiver + ' = $1';
    });
    const { rows } = await pool.query(selections.join(' UNION ALL ') + ' ORDER BY created_at DESC, kind, id DESC', [actor]);
    return { incoming: rows.filter(row => !row.outgoing), outgoing: rows.filter(row => row.outgoing) };
}

function createRequestsRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    router.param('kind', (req, res, next, kind) => next(Object.hasOwn(types, kind) ? undefined : unavailable()));
    router.param('id', (req, res, next, id) => next(validId(id) ? undefined : unavailable()));

    router.get('/', async (req, res) => res.json(await listRequests(req.session.userId)));

    router.post('/:kind/:id', checkOrigin, async (req, res) => {
        const { kind, id } = req.params;
        const config = types[kind];
        const actor = req.session.userId;
        const message = messageFrom(jsonBody(req));
        const row = await transaction(async db => {
            const recipient = kind === 'housing' ? await lockListing(db, id) : id;
            if (recipient === actor) throw unavailable();
            await lockPair(db, actor, recipient);
            await assertVisible(kind, actor, id, db);
            const { rows: [created] } = await db.query(
                'INSERT INTO ' + config.table + ' (sender_id, ' + config.target + ', message) VALUES ($1, $2, $3) RETURNING id, status',
                [actor, id, message]
            );
            return created;
        });
        res.status(201).json({ request: row });
    });

    router.put('/:kind/:id/status', checkOrigin, async (req, res) => {
        const { kind, id } = req.params;
        const config = types[kind];
        const actor = req.session.userId;
        const body = jsonBody(req);
        const { status } = body;
        if (Object.keys(body).length !== 1 || !['accepted', 'rejected', 'cancelled'].includes(status)) {
            throw new InteractionError(400, 'Вибери допустиму дію для запиту.');
        }

        const row = await transaction(async db => {
            const initial = await findRequest(db, config, id, actor);
            if (kind === 'housing') await lockListing(db, initial.listing_id);
            await lockPair(db, initial.sender_id, initial.recipient);
            const current = await findRequest(db, config, id, actor, true);
            if (actor !== (status === 'cancelled' ? current.sender_id : current.recipient)) {
                throw new InteractionError(403, 'Ця дія недоступна для твоєї ролі в запиті.');
            }
            if (current.status !== 'pending') throw new InteractionError(409, 'Запит уже опрацьовано.');

            let conversation = null;
            if (status === 'accepted') {
                await assertVisible(kind, current.sender_id, current[config.target], db);
                const pair = [current.sender_id, current.recipient];
                await db.query(
                    'INSERT INTO conversations (user1_id, user2_id) VALUES (LEAST($1::bigint, $2::bigint), GREATEST($1::bigint, $2::bigint)) '
                    + 'ON CONFLICT (user1_id, user2_id) DO NOTHING', pair
                );
                const { rows: [chat] } = await db.query(
                    'SELECT id FROM conversations WHERE user1_id = LEAST($1::bigint, $2::bigint) AND user2_id = GREATEST($1::bigint, $2::bigint)', pair
                );
                conversation = chat.id;
            }

            const { rows: [updated] } = await db.query(
                'UPDATE ' + config.table + ' SET status = $2, conversation_id = $3, updated_at = clock_timestamp() '
                + 'WHERE id = $1 RETURNING id, status, conversation_id, updated_at', [id, status, conversation]
            );
            return updated;
        });
        res.json({ request: row });
    });

    router.use((error, req, res, next) => {
        if (error.code === '23505' && duplicateConstraints.includes(error.constraint)) {
            return res.status(409).json({ error: 'Уже є активний або прийнятий запит.' });
        }
        handleInteractionError(error, req, res, next);
    });
    return router;
}

module.exports = createRequestsRouter;
