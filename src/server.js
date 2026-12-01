
const express = require('express');
const path = require('path');
const session = require('express-session');
const pool = require('./db.cjs');
const createAuthRouter = require('./routes/auth');
const createProfileRouter = require('./routes/profile');
const createQuestionnaireRouter = require('./routes/questionnaires');

const createRoommatesRouter = require('./routes/roommates');
const createHousingRouter = require('./routes/housing');
const createFavoritesRouter = require('./routes/favorites');
const createRequestsRouter = require('./routes/requests');
const createChatsRouter = require('./routes/chats');
const createBlocksRouter = require('./routes/blocks');
const navigationCountsRouter = require('./routes/navigation-counts');

const app = express();
const PORT = process.env.PORT || 3000;

// Обробка JSON-запитів
app.use(express.json({ limit: '16kb' }));

const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret?.trim()) {
    throw new Error('Встановіть змінну середовища SESSION_SECRET для запуску сервера.');
}

const cookieName = 'roomiematch.sid';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: false, path: '/' };

app.use('/api', session({
    name: cookieName,
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { ...cookieOptions, maxAge: 2 * 60 * 60 * 1000 }
}));
app.use('/api/auth', createAuthRouter({ port: PORT, cookieName, cookieOptions }));
app.use('/api/profile', createProfileRouter(PORT));
app.use('/api/habits', createQuestionnaireRouter('habits', PORT));
app.use('/api/preferences', createQuestionnaireRouter('preferences', PORT));

app.use('/api/roommates', createRoommatesRouter());
app.use('/api/housing', createHousingRouter(PORT));
app.use('/api/favorites', createFavoritesRouter(PORT));
app.use('/api/requests', createRequestsRouter(PORT));
app.use('/api/chats', createChatsRouter(PORT));
app.use('/api/blocks', createBlocksRouter(PORT));
app.use('/api/navigation-counts', navigationCountsRouter);

// Підключення файлів інтерфейсу
app.use(express.static(path.join(__dirname, '..', 'public')));

// Перевірка роботи сервера та бази даних
app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');

        res.json({
            status: 'ok',
            application: 'RoomieMatch',
            database: 'connected'
        });
    } catch (error) {
        console.error('Помилка бази даних:', error.message);

        res.status(503).json({
            status: 'error',
            database: 'disconnected'
        });
    }
});

// Обробка помилок неактивних з'єднань із БД
pool.on('error', (error) => {
    console.error('Помилка PostgreSQL:', error.message);
});

app.use('/api', (error, req, res, next) => {
    if (res.headersSent) return next(error);

    if (error.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Некоректний формат JSON.' });
    }
    if (error.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Тіло запиту завелике.' });
    }
    if (error.status === 415) {
        return res.status(415).json({ error: 'Формат тіла запиту не підтримується.' });
    }

    console.error('Помилка API:', error.code ?? error.name);
    res.status(500).json({ error: 'Сталася помилка сервера. Спробуйте пізніше.' });
});

// Запуск сервера
app.listen(PORT, '127.0.0.1', () => {
    console.log(`RoomieMatch запущено: http://127.0.0.1:${PORT}`);
});
