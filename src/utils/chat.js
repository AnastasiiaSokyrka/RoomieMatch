const { InteractionError, validId } = require('./interaction');

function messageContent(body) {
    const value = body.content;
    if (Object.keys(body).length !== 1 || typeof value !== 'string' || !value.trim()
        || value.includes('\0') || Array.from(value).length > 2000) {
        throw new InteractionError(400, 'Напиши повідомлення від 1 до 2000 символів.');
    }
    return value;
}

function readMessageIds(body) {
    const ids = body.message_ids;
    if (Object.keys(body).length !== 1 || !Array.isArray(ids) || ids.length > 250 || !ids.every(validId)) {
        throw new InteractionError(400, 'Передай до 250 ідентифікаторів показаних повідомлень.');
    }
    return [...new Set(ids)];
}

module.exports = { messageContent, readMessageIds };
