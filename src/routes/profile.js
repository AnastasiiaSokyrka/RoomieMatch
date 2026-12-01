const { Router, raw } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { validateProfile, ageFromDate } = require('../utils/profile');
const { profileFields, questionnaireFields, questionnaireJoins, readProfileState } = require('../utils/profile-state');
const {
    sendProfilePhoto, urlPrefix, photoTypes, photoName, maxPhotoBytes, preparePhoto, storePhoto, removePhoto
} = require('../utils/profile-photo');

function profileResponse(row) {
    return { profile: row ? { ...row, age: ageFromDate(row.birth_date) } : null };
}

async function setPhoto(userId, url) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // Серіалізуємо заміну та видалення навіть до створення першого профілю.
        await client.query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
        const { rows: [oldProfile] } = await client.query(
            'SELECT photo_url FROM profiles WHERE user_id = $1', [userId]
        );

        if (url) {
            await client.query(
                'INSERT INTO profiles (user_id, photo_url) VALUES ($1, $2) '
                + 'ON CONFLICT (user_id) DO UPDATE SET photo_url = EXCLUDED.photo_url',
                [userId, url]
            );
        } else if (oldProfile?.photo_url) {
            await client.query('UPDATE profiles SET photo_url = NULL WHERE user_id = $1', [userId]);
        }

        await client.query('COMMIT');
        return oldProfile?.photo_url;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

function createProfileRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    const acceptedTypes = Object.values(photoTypes);

    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.get('/me', async (req, res) => {
        const { rows: [row] } = await pool.query(
            'SELECT p.*, ' + questionnaireFields
            + ' FROM (SELECT ' + profileFields + ' FROM profiles WHERE user_id = $1) AS p '
            + 'RIGHT JOIN (SELECT $1::bigint AS id) AS owner ON p.user_id = owner.id '
            + questionnaireJoins('owner.id'),
            [req.session.userId]
        );
        const { profile, completion } = readProfileState(row);
        res.json({ profile, completion });
    });

    router.put('/me', checkOrigin, async (req, res) => {
        if (!req.is('application/json')) {
            return res.status(415).json({ error: 'Надішли дані профілю у форматі JSON.' });
        }

        let entries;
        try {
            entries = validateProfile(req.body);
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }

        // Назви колонок беруться лише з перевіреного переліку, значення передаються параметрами.
        const columns = entries.map(([field]) => field);
        const values = [req.session.userId, ...entries.map(([, value]) => value)];
        const placeholders = values.map((_, index) => '$' + (index + 1));
        const updates = columns.map(field => field + ' = EXCLUDED.' + field);
        const assignments = updates.length ? updates.join(', ') : 'user_id = EXCLUDED.user_id';

        try {
            const { rows: [row] } = await pool.query(
                'INSERT INTO profiles (' + ['user_id', ...columns].join(', ') + ') '
                + 'VALUES (' + placeholders.join(', ') + ') ON CONFLICT (user_id) DO UPDATE SET '
                + assignments + ' RETURNING ' + profileFields,
                values
            );
            res.json(profileResponse(row));
        } catch (error) {
            if (error.code === '23514' && error.constraint === 'profiles_budget_range') {
                return res.status(400).json({ error: 'Мінімальний бюджет не може перевищувати максимальний.' });
            }
            throw error;
        }
    });

    router.put('/me/photo', checkOrigin, (req, res, next) => {
        if (!req.is(acceptedTypes)) {
            return res.status(415).json({ error: 'Вибери фотографію у форматі JPEG, PNG або WebP.' });
        }
        next();
    }, raw({ type: acceptedTypes, limit: maxPhotoBytes, inflate: false }), async (req, res) => {
        const image = await preparePhoto(req.body, req.is(acceptedTypes));
        if (!image) {
            return res.status(415).json({ error: 'Фото пошкоджене, завелике за роздільністю або має недопустимий формат.' });
        }

        const url = await storePhoto(image);
        let oldUrl;
        try {
            oldUrl = await setPhoto(req.session.userId, url);
        } catch (error) {
            await removePhoto(url);
            throw error;
        }

        await removePhoto(oldUrl);
        res.json({ photo_url: url });
    });

    router.delete('/me/photo', checkOrigin, async (req, res) => {
        const oldUrl = await setPhoto(req.session.userId, null);
        await removePhoto(oldUrl);
        res.status(204).end();
    });

    router.get('/me/photo/:name', async (req, res, next) => {
        const { name } = req.params;
        if (!photoName.test(name)) return res.status(404).json({ error: 'Фото не знайдено.' });

        const { rowCount } = await pool.query(
            'SELECT 1 FROM profiles WHERE user_id = $1 AND photo_url = $2',
            [req.session.userId, urlPrefix + name]
        );
        if (!rowCount) return res.status(404).json({ error: 'Фото не знайдено.' });

        sendProfilePhoto(name, res, next);
    });

    router.use((error, req, res, next) => {
        if (error.type === 'entity.too.large' && req.path === '/me/photo') {
            return res.status(413).json({ error: 'Розмір фото не може перевищувати 5 МБ.' });
        }
        next(error);
    });
    return router;
}

module.exports = createProfileRouter;
