const test = require('node:test');
const assert = require('node:assert/strict');
const { messageContent, readMessageIds } = require('../src/utils/chat');

test('Текст повідомлення зберігає Unicode, посилання та розмітку як звичайний текст', () => {
    const content = 'Привіт 😀 https://example.com <b>текст</b>';
    assert.equal(messageContent({ content }), content);
    assert.equal(messageContent({ content: '😀'.repeat(2000) }), '😀'.repeat(2000));
});

test('Порожні, завеликі або сторонні поля повідомлення відхиляються', () => {
    for (const body of [{}, { content: 1 }, { content: '\t \n' }, { content: '\0' },
        { content: '😀'.repeat(2001) }, { content: 'Привіт', sender_id: '1' }]) {
        assert.throws(() => messageContent(body), { status: 400 });
    }
});

test('Підтвердження прочитання приймає обмежений список точних ID і прибирає повтори', () => {
    assert.deepEqual(readMessageIds({ message_ids: ['1', '1', '9223372036854775807'] }), ['1', '9223372036854775807']);
    for (const body of [{ message_ids: '1' }, { message_ids: ['0'] }, { message_ids: [1] },
        { message_ids: ['9223372036854775808'] }, { message_ids: Array(251).fill('1') }]) {
        assert.throws(() => readMessageIds(body), { status: 400 });
    }
});
