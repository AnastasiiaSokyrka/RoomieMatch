const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { validateAnswers, validateRequired } = require('../utils/questionnaires');

function upsertAnswers(db, table, userId, answers) {
    const fields = Object.keys(answers);
    const values = [userId, ...Object.values(answers)];
    const placeholders = values.map((_, index) => '$' + (index + 1));
    const updates = fields.map(field => field + ' = EXCLUDED.' + field);
    const assignments = updates.length ? updates.join(', ') : 'user_id = EXCLUDED.user_id';

    // Імена таблиць і колонок надходять лише з внутрішнього переліку.
    return db.query(
        'INSERT INTO ' + table + ' (' + ['user_id', ...fields].join(', ') + ') '
        + 'VALUES (' + placeholders.join(', ') + ') ON CONFLICT (user_id) DO UPDATE SET '
        + assignments + ' RETURNING *',
        values
    );
}

async function savePreferences(userId, answers) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // Блокуємо рядок користувача, навіть якщо чернетку ще не створено.
        await client.query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
        const { rows: [previous] } = await client.query('SELECT * FROM preferences WHERE user_id = $1', [userId]);
        const merged = { ...previous, ...answers };
        delete merged.user_id;

        const error = validateRequired(merged);
        if (error) {
            await client.query('ROLLBACK');
            return { error };
        }

        const result = await upsertAnswers(client, 'preferences', userId, merged);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

function createQuestionnaireRouter(table, port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);

    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.get('/me', async (req, res) => {
        const { rows: [row] } = await pool.query(
            'SELECT * FROM ' + table + ' WHERE user_id = $1',
            [req.session.userId]
        );
        res.json({ [table]: row ?? null });
    });

    router.put('/me', checkOrigin, async (req, res) => {
        if (!req.is('application/json')) {
            return res.status(415).json({ error: 'Надішли відповіді у форматі JSON.' });
        }

        const error = validateAnswers(table, req.body);
        if (error) return res.status(400).json({ error });

        const userId = req.session.userId;
        const result = table === 'preferences'
            ? await savePreferences(userId, req.body)
            : await upsertAnswers(pool, table, userId, req.body);
        if (result.error) return res.status(400).json({ error: result.error });

        res.json({ [table]: result.rows[0] });
    });

    return router;
}

module.exports = createQuestionnaireRouter;
