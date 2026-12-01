const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { InteractionError, validId, unavailable, transaction, lockPair, handleInteractionError } = require('../utils/interaction');

const pair = (left, right) => '((' + left + ' = $1 AND ' + right + ' = $2) OR ('
    + left + ' = $2 AND ' + right + ' = $1))';

function createBlocksRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    router.param('id', (req, res, next, id) => next(validId(id) ? undefined : unavailable()));

    router.get('/', async (req, res) => {
        const { rows } = await pool.query(
            'SELECT blocked_id AS id, created_at FROM blocked_users WHERE blocker_id = $1 ORDER BY created_at DESC, blocked_id',
            [req.session.userId]
        );
        res.json({ blocked: rows });
    });

    router.put('/:id', checkOrigin, async (req, res) => {
        const actor = req.session.userId, target = req.params.id;
        if (actor === target) throw new InteractionError(400, 'Не можна заблокувати власний обліковий запис.');

        await transaction(async db => {
            await lockPair(db, actor, target);
            const { rowCount } = await db.query('SELECT 1 FROM users WHERE id = $1', [target]);
            if (!rowCount) throw unavailable();
            const ids = [actor, target];
            await db.query('INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', ids);
            await db.query("UPDATE roommate_requests SET status = 'cancelled', updated_at = clock_timestamp() "
                + "WHERE status = 'pending' AND " + pair('sender_id', 'receiver_id'), ids);
            await db.query("UPDATE housing_requests r SET status = 'cancelled', updated_at = clock_timestamp() "
                + "FROM housing_listings l WHERE l.id = r.listing_id AND r.status = 'pending' AND "
                + pair('r.sender_id', 'l.user_id'), ids);
            await db.query('DELETE FROM favorite_profiles WHERE ' + pair('user_id', 'profile_user_id'), ids);
            await db.query('DELETE FROM favorite_listings f USING housing_listings l WHERE l.id = f.listing_id AND '
                + pair('f.user_id', 'l.user_id'), ids);
        });
        res.json({ blocked: true });
    });

    router.delete('/:id', checkOrigin, async (req, res) => {
        const actor = req.session.userId, target = req.params.id;
        await transaction(async db => {
            await lockPair(db, actor, target);
            await db.query('DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2', [actor, target]);
        });
        res.status(204).end();
    });

    router.use(handleInteractionError);
    return router;
}

module.exports = createBlocksRouter;
