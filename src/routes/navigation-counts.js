const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth } = require('../middleware/auth');

const router = Router();

router.get('/', requireAuth, async (req, res) => {
    const { rows: [counts] } = await pool.query(
        `SELECT (
            (SELECT count(*) FROM roommate_requests
                WHERE receiver_id = $1 AND status = 'pending')
            + (SELECT count(*) FROM housing_requests r
                JOIN housing_listings l ON l.id = r.listing_id
                WHERE l.user_id = $1 AND r.status = 'pending')
        )::int AS requests, (
            SELECT count(*)::int FROM conversations c
            JOIN messages m ON m.conversation_id = c.id
            WHERE (c.user1_id = $1 OR c.user2_id = $1)
                AND m.sender_id <> $1 AND m.read_at IS NULL AND m.deleted_at IS NULL
        ) AS chats`,
        [req.session.userId]
    );
    res.set('Cache-Control', 'no-store').json(counts);
});

module.exports = router;
