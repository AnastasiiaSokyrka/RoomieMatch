function requireAuth(req, res, next) {
    if (!req.session?.userId) {
        return res.status(401).json({ error: 'Спочатку увійдіть до облікового запису.' });
    }

    next();
}

function requireLocalOrigin(port) {
    const allowedOrigins = new Set([
        new URL(`http://127.0.0.1:${port}`).origin,
        new URL(`http://localhost:${port}`).origin
    ]);

    return (req, res, next) => {
        if (!allowedOrigins.has(req.get('Origin'))) {
            return res.status(403).json({ error: 'Походження запиту не дозволено.' });
        }

        next();
    };
}

module.exports = { requireAuth, requireLocalOrigin };
