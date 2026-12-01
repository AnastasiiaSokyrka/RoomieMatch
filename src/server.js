
const express = require('express');
const path = require('path');
const pool = require('./db.cjs');

const app = express();
const PORT = process.env.PORT || 3000;

// Обробка JSON-запитів
app.use(express.json());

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

// Запуск сервера
app.listen(PORT, '127.0.0.1', () => {
    console.log(`RoomieMatch запущено: http://127.0.0.1:${PORT}`);
});
