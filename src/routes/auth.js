const { randomBytes } = require('node:crypto');
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { hashPassword, verifyPassword } = require('../utils/passwords');

// Виконуємо scrypt і тоді, коли обліковий запис не знайдено.
const dummyHash = `scrypt:${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;

function validateCredentials(req, res, next) {
    if (!req.is('application/json')) {
        return res.status(415).json({ error: 'Надішліть дані у форматі JSON.' });
    }

    const { email, password } = req.body ?? {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (normalizedEmail.length > 255 || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: 'Вкажіть коректну електронну адресу.' });
    }

    const length = typeof password === 'string' ? Array.from(password).length : 0;
    if (length < 12 || length > 128) {
        return res.status(400).json({ error: 'Пароль має містити від 12 до 128 символів.' });
    }

    res.locals.email = normalizedEmail;
    next();
}

async function startSession(req, userId) {
    await new Promise((resolve, reject) => {
        req.session.regenerate((error) => error ? reject(error) : resolve());
    });

    req.session.userId = userId;
    await new Promise((resolve, reject) => {
        req.session.save((error) => error ? reject(error) : resolve());
    });
}

function createAuthRouter({ port, cookieName, cookieOptions }) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    const limitLogin = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: 'Забагато спроб входу. Спробуйте пізніше.' }
    });

    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.post('/register', checkOrigin, validateCredentials, async (req, res) => {
        if (req.body.ageConfirmed !== true) {
            return res.status(400).json({ error: 'Підтвердьте, що вам виповнилося 18 років.' });
        }

        const passwordHash = await hashPassword(req.body.password);
        const { rows: [user] } = await pool.query(
            `INSERT INTO users (email, password_hash)
             VALUES ($1, $2)
             ON CONFLICT (email) DO NOTHING
             RETURNING id, email, created_at`,
            [res.locals.email, passwordHash]
        );

        if (!user) {
            return res.status(409).json({ error: 'Обліковий запис із цією електронною адресою вже існує.' });
        }

        await startSession(req, user.id);
        res.status(201).json({ user });
    });

    router.post('/login', checkOrigin, limitLogin, validateCredentials, async (req, res) => {
        const { rows: [user] } = await pool.query(
            'SELECT id, email, created_at, password_hash FROM users WHERE email = $1',
            [res.locals.email]
        );

        const validPassword = await verifyPassword(req.body.password, user?.password_hash ?? dummyHash);
        if (!user || !validPassword) {
            return res.status(401).json({ error: 'Неправильна електронна адреса або пароль.' });
        }

        const { id, email, created_at } = user;
        await startSession(req, id);
        res.json({ user: { id, email, created_at } });
    });

    router.post('/logout', checkOrigin, (req, res, next) => {
        req.session.destroy((error) => {
            if (error) return next(error);

            res.clearCookie(cookieName, cookieOptions);
            res.status(204).end();
        });
    });

    router.get('/me', requireAuth, async (req, res) => {
        const { rows: [user] } = await pool.query(
            'SELECT id, email, created_at FROM users WHERE id = $1',
            [req.session.userId]
        );

        if (!user) {
            return res.status(401).json({ error: 'Обліковий запис недоступний. Увійдіть знову.' });
        }

        res.json({ user });
    });

    return router;
}

module.exports = createAuthRouter;
