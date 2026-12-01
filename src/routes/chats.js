const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { findRoommates, publicProfile } = require('./roommates');
const {
    InteractionError, validId, unavailable, jsonBody, transaction, lockPair, handleInteractionError
} = require('../utils/interaction');
const { messageContent, readMessageIds } = require('../utils/chat');

const otherId = 'CASE WHEN c.user1_id = $1 THEN c.user2_id ELSE c.user1_id END';
const bothDirections = '(b.blocker_id = c.user1_id AND b.blocked_id = c.user2_id) '
    + 'OR (b.blocker_id = c.user2_id AND b.blocked_id = c.user1_id)';
const chatFields = 'c.id, (' + otherId + ') AS peer_id, '
    + 'EXISTS (SELECT 1 FROM blocked_users b WHERE ' + bothDirections + ') AS blocked, '
    + 'EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = $1 AND b.blocked_id = ('
    + otherId + ')) AS blocked_by_me';
const membership = '(c.user1_id = $1 OR c.user2_id = $1)';
const messageFields = 'id, sender_id = $1 AS own, content, created_at, read_at, edited_at, deleted_at';

async function chatFor(db, actor, id) {
    const { rows: [chat] } = await db.query(
        'SELECT ' + chatFields + ' FROM conversations c WHERE ' + membership + ' AND c.id = $2', [actor, id]
    );
    if (!chat) throw unavailable();
    return chat;
}

async function decorateChats(actor, chats) {
    const ids = chats.filter(chat => !chat.blocked).map(chat => chat.peer_id);
    const visible = ids.length ? (await findRoommates(actor, {}, ids)).roommates : [];
    const profiles = new Map(visible.map(({ candidate, compatibility }) => {
        const person = publicProfile(candidate, compatibility);
        return [person.id, person];
    }));
    return chats.map(chat => {
        const profile = profiles.get(chat.peer_id);
        return {
            ...chat,
            display_name: profile?.display_name ?? 'Співрозмовник',
            photo_url: profile?.photo_url ?? null
        };
    });
}

async function changeChat(req, work) {
    const actor = req.session.userId;
    const id = req.params.id;
    return transaction(async db => {
        const chat = await chatFor(db, actor, id);
        await lockPair(db, actor, chat.peer_id);
        if ((await chatFor(db, actor, id)).blocked) {
            throw new InteractionError(403, 'Через особисте блокування чат доступний лише для читання.');
        }
        return work(db, actor, id);
    });
}

function createChatsRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    for (const param of ['id', 'messageId']) {
        router.param(param, (req, res, next, id) => next(validId(id) ? undefined : unavailable()));
    }

    router.get('/', async (req, res) => {
        const actor = req.session.userId;
        const { rows } = await pool.query(
            'SELECT ' + chatFields + ', last.id AS last_message_id, last.content AS last_message, '
            + 'last.created_at AS last_message_at, last.deleted_at AS last_message_deleted_at, '
            + '(SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> $1 '
            + 'AND m.read_at IS NULL AND m.deleted_at IS NULL) AS unread '
            + 'FROM conversations c LEFT JOIN LATERAL (SELECT id, content, created_at, deleted_at FROM messages m '
            + 'WHERE m.conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) last ON true '
            + 'WHERE ' + membership + ' ORDER BY last.created_at DESC NULLS LAST, c.id DESC', [actor]
        );
        res.json({ chats: await decorateChats(actor, rows) });
    });

    router.get('/:id', async (req, res) => {
        const actor = req.session.userId;
        const chat = await chatFor(pool, actor, req.params.id);
        const { rows } = await pool.query('SELECT ' + messageFields + ' FROM messages '
            + 'WHERE conversation_id = $2 ORDER BY created_at, id', [actor, chat.id]);
        const [details] = await decorateChats(actor, [chat]);
        res.json({ chat: details, messages: rows });
    });

    router.post('/:id/messages', checkOrigin, async (req, res) => {
        const content = messageContent(jsonBody(req));
        const message = await changeChat(req, async (db, actor, id) => {
            const { rows: [row] } = await db.query(
                'INSERT INTO messages (sender_id, conversation_id, content) VALUES ($1, $2, $3) RETURNING ' + messageFields,
                [actor, id, content]
            );
            return row;
        });
        res.status(201).json({ message });
    });

    router.put('/:id/messages/:messageId', checkOrigin, async (req, res) => {
        const content = messageContent(jsonBody(req));
        const message = await changeChat(req, async (db, actor, id) => {
            const { rows: [row] } = await db.query(
                'UPDATE messages SET content = $4, edited_at = clock_timestamp() WHERE sender_id = $1 '
                + 'AND conversation_id = $2 AND id = $3 AND deleted_at IS NULL RETURNING ' + messageFields,
                [actor, id, req.params.messageId, content]
            );
            if (!row) throw unavailable();
            return row;
        });
        res.json({ message });
    });

    router.delete('/:id/messages/:messageId', checkOrigin, async (req, res) => {
        await changeChat(req, async (db, actor, id) => {
            const { rowCount } = await db.query(
                'UPDATE messages SET content = NULL, deleted_at = clock_timestamp() WHERE sender_id = $1 '
                + 'AND conversation_id = $2 AND id = $3 AND deleted_at IS NULL', [actor, id, req.params.messageId]
            );
            if (!rowCount) throw unavailable();
        });
        res.status(204).end();
    });

    router.put('/:id/read', checkOrigin, async (req, res) => {
        const ids = readMessageIds(jsonBody(req));
        const read = await changeChat(req, async (db, actor, id) => {
            const { rows } = await db.query(
                'UPDATE messages SET read_at = clock_timestamp() WHERE conversation_id = $2 AND sender_id <> $1 '
                + 'AND id = ANY($3::bigint[]) AND read_at IS NULL AND deleted_at IS NULL RETURNING id, read_at',
                [actor, id, ids]
            );
            return rows;
        });
        res.json({ read });
    });

    router.use(handleInteractionError);
    return router;
}

module.exports = createChatsRouter;
