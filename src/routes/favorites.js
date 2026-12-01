const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { findRoommates, publicProfile } = require('./roommates');
const { visibleHousing } = require('./housing');
const { validId, unavailable, transaction, lockPair, lockListing, handleInteractionError } = require('../utils/interaction');

function createFavoritesRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    router.param('id', (req, res, next, id) => next(validId(id) ? undefined : unavailable()));

    for (const [kind, table, field] of [
        ['profiles', 'favorite_profiles', 'profile_user_id'],
        ['listings', 'favorite_listings', 'listing_id']
    ]) {
        const path = '/' + kind;
        const isProfile = kind === 'profiles';
        const saved = userId => pool.query('SELECT ' + field + ' AS id FROM ' + table
            + ' WHERE user_id = $1 ORDER BY created_at DESC, ' + field + ' DESC', [userId]);

        router.get(path + '/ids', async (req, res) => {
            const { rows } = await saved(req.session.userId);
            res.json({ ids: rows.map(row => row.id) });
        });

        router.get(path, async (req, res) => {
            const userId = req.session.userId;
            const { rows } = await saved(userId);
            const ids = rows.map(row => row.id);
            let visible = [];
            if (ids.length) {
                if (isProfile) {
                    const { roommates } = await findRoommates(userId, {}, ids);
                    visible = roommates.map(({ candidate, compatibility }) => publicProfile(candidate, compatibility));
                } else {
                    visible = await visibleHousing(userId, ids);
                }
            }
            const objects = new Map(visible.map(item => [item.id, item]));
            res.json({ favorites: ids.map(id => ({ id, item: objects.get(id) ?? null })) });
        });

        router.put(path + '/:id', checkOrigin, async (req, res) => {
            const userId = req.session.userId;
            const { id } = req.params;
            await transaction(async db => {
                const ownerId = isProfile ? id : await lockListing(db, id);
                if (ownerId === userId) throw unavailable();
                await lockPair(db, userId, ownerId);
                const visible = isProfile
                    ? (await findRoommates(userId, {}, id, db)).roommates
                    : await visibleHousing(userId, [id], db);
                if (!visible.length) throw unavailable();
                await db.query('INSERT INTO ' + table + ' (user_id, ' + field + ') VALUES ($1, $2) ON CONFLICT DO NOTHING',
                    [userId, id]);
            });
            res.json({ saved: true });
        });

        router.delete(path + '/:id', checkOrigin, async (req, res) => {
            await pool.query('DELETE FROM ' + table + ' WHERE user_id = $1 AND ' + field + ' = $2',
                [req.session.userId, req.params.id]);
            res.status(204).end();
        });
    }

    router.use(handleInteractionError);
    return router;
}

module.exports = createFavoritesRouter;
