const chatId = new URLSearchParams(location.search).get('id');
const chatBase = '/api/chats';
const chatList = document.querySelector('#chat-list');
const activeChat = document.querySelector('#active-chat');
const chatTitle = document.querySelector('#chat-title');
const chatBlockAction = document.querySelector('#chat-block-action');
const chatRestriction = document.querySelector('#chat-restriction');
const historyPanel = document.querySelector('#chat-history');
const compose = document.querySelector('#chat-compose');
const draft = document.querySelector('#chat-draft');
const send = document.querySelector('#chat-submit');
const cancelEdit = document.querySelector('#chat-cancel-edit');
const chatStatus = document.querySelector('#chat-status');
const chatError = document.querySelector('#chat-error');
const timeFormat = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' });
let active = false;
let timer;
let loading = false;
let changing = false;
let refreshNeeded = false;
let editId = null;
let chatSignature = '';
let listSignature = '';
let actionSignature = '';
let currentChat = null;

function chatPath(suffix = '') {
    return chatBase + '/' + encodeURIComponent(chatId) + suffix;
}

function renderChats(chats) {
    const signature = JSON.stringify(chats);
    if (signature === listSignature) return;
    listSignature = signature;
    chatList.replaceChildren();
    if (!chats.length) chatList.append(interactionNode('p', 'Чат з’явиться після прийняття запиту.'));
    for (const chat of chats) {
        const link = interactionNode('a', undefined, 'chat-link');
        link.href = '/messages.html?id=' + encodeURIComponent(chat.id);
        if (chat.id === chatId) link.setAttribute('aria-current', 'page');
        const placeholder = interactionNode('span', '◉', 'chat-avatar');
        placeholder.setAttribute('aria-hidden', 'true');
        if (chat.photo_url) {
            const image = interactionNode('img', undefined, 'chat-avatar');
            image.alt = '';
            image.addEventListener('error', () => image.replaceWith(placeholder), { once: true });
            image.src = chat.photo_url;
            link.append(image);
        } else link.append(placeholder);
        const text = interactionNode('span', undefined, 'chat-list-text');
        text.append(interactionNode('strong', chat.display_name));
        const preview = chat.last_message_deleted_at ? 'Повідомлення видалено' : chat.last_message ?? 'Повідомлень ще немає';
        text.append(interactionNode('span', preview, 'chat-preview'));
        if (chat.last_message_at) text.append(interactionNode('small', timeFormat.format(new Date(chat.last_message_at))));
        if (chat.blocked) text.append(interactionNode('small', 'Лише читання'));
        if (chat.unread) text.append(interactionNode('strong', 'Непрочитаних: ' + chat.unread));
        link.append(text);
        chatList.append(link);
    }
}

function resetCompose() {
    editId = null;
    draft.value = '';
    send.textContent = 'Надіслати';
    document.querySelector('#chat-draft-label').textContent = 'Повідомлення';
    cancelEdit.hidden = true;
}

function renderChat(chat, messages) {
    activeChat.hidden = false;
    currentChat = chat;
    chatTitle.textContent = chat.display_name;
    chatRestriction.hidden = !chat.blocked;
    compose.hidden = chat.blocked;
    const actions = JSON.stringify([chat.peer_id, chat.blocked_by_me]);
    if (actions !== actionSignature) {
        actionSignature = actions;
        chatBlockAction.replaceChildren(blockControl(chat.peer_id, chat.blocked_by_me, async () => {
            await refresh();
        }));
    }

    const signature = JSON.stringify([chat.blocked, messages]);
    if (signature === chatSignature) return;
    const firstRender = !chatSignature;
    chatSignature = signature;
    const top = historyPanel.scrollTop;
    const nearBottom = historyPanel.scrollHeight - historyPanel.clientHeight - top < 48;
    historyPanel.replaceChildren();
    if (!messages.length) historyPanel.append(interactionNode('p', 'Повідомлень ще немає.', 'muted'));
    for (const message of messages) {
        const article = interactionNode('article', undefined, message.own ? 'chat-message chat-message-own' : 'chat-message');
        if (!message.own && !message.deleted_at && !message.read_at) article.dataset.unreadId = message.id;
        article.append(interactionNode('p', message.deleted_at ? 'Повідомлення видалено' : message.content, 'roommate-bio'));
        const meta = [timeFormat.format(new Date(message.created_at))];
        if (!message.deleted_at && message.edited_at) meta.push('відредаговано');
        if (message.own && !message.deleted_at) meta.push(message.read_at ? 'прочитано' : 'надіслано');
        article.append(interactionNode('small', meta.join(' · ')));
        if (message.own && !message.deleted_at && !chat.blocked) {
            const actions = interactionNode('div', undefined, 'actions');
            actions.append(interactionButton('Редагувати', () => {
                editId = message.id;
                draft.value = message.content;
                document.querySelector('#chat-draft-label').textContent = 'Редагування повідомлення';
                send.textContent = 'Зберегти';
                cancelEdit.hidden = false;
                draft.focus();
            }, chatError), interactionButton('Видалити', async () => {
                if (!window.confirm('Видалити повідомлення?')) return;
                await mutateChat(async () => {
                    await apiRequest(chatPath('/messages/' + message.id), 'DELETE');
                    if (editId === message.id) resetCompose();
                });
            }, chatError));
            article.append(actions);
        }
        historyPanel.append(article);
    }
    historyPanel.scrollTop = firstRender || nearBottom ? historyPanel.scrollHeight : top;
}

async function markVisibleMessages() {
    if (!active || document.hidden || currentChat?.blocked) return;
    const panel = historyPanel.getBoundingClientRect();
    const top = Math.max(0, panel.top);
    const bottom = Math.min(window.innerHeight, panel.bottom);
    const ids = [...historyPanel.querySelectorAll('[data-unread-id]')].filter(article => {
        const bounds = article.getBoundingClientRect();
        return bounds.bottom > top && bounds.top < bottom;
    }).map(article => article.dataset.unreadId).slice(0, 250);
    if (!ids.length) return;
    try {
        await apiRequest(chatPath('/read'), 'PUT', { message_ids: ids });
    } catch (error) {
        if (error.status !== 403) throw error;
    }
}

function scheduleRefresh() {
    clearTimeout(timer);
    if (active && !document.hidden) timer = setTimeout(refresh, refreshNeeded ? 0 : 5000);
}

async function refresh() {
    if (!active || document.hidden) return;
    if (loading || changing) {
        refreshNeeded = true;
        return;
    }
    loading = true;
    refreshNeeded = false;
    let delay = true;
    try {
        let detail;
        if (chatId) {
            try {
                detail = await apiRequest(chatPath());
            } catch (error) {
                if (error.status !== 404) throw error;
                activeChat.hidden = true;
                currentChat = null;
                chatError.textContent = error.message;
            }
        }

        if (detail && active && !document.hidden && !changing) {
            renderChat(detail.chat, detail.messages);
            // Два кадри дають браузеру відобразити історію перед підтвердженням.
            await new Promise(resolve => {
                const timeout = setTimeout(resolve, 100);
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    clearTimeout(timeout);
                    resolve();
                }));
            });
            if (!changing) await markVisibleMessages();
        }
        if (!active || document.hidden) return;
        const { chats } = await apiRequest(chatBase);
        if (!active || document.hidden) return;
        renderChats(chats);
        chatStatus.textContent = chats.length && !chatId ? 'Вибери чат зі списку.' : '';
        if (detail || !chatId) chatError.textContent = '';
    } catch (error) {
        chatStatus.textContent = '';
        showInteractionError(chatError, error);
        if (error.status === 401) delay = false;
    } finally {
        loading = false;
        if (delay) scheduleRefresh();
    }
}

async function mutateChat(work) {
    if (changing) return;
    changing = true;
    send.disabled = true;
    chatError.textContent = '';
    let failure;
    try {
        await work();
    } catch (error) {
        failure = error;
    } finally {
        changing = false;
        send.disabled = false;
        // Після помилки наступне оновлення теж перевірить стан блокування.
        await refresh();
        if (failure) showInteractionError(chatError, failure);
    }
}

compose.addEventListener('submit', event => {
    event.preventDefault();
    const content = draft.value;
    if (!content.trim() || Array.from(content).length > 2000) {
        chatError.textContent = 'Напиши повідомлення від 1 до 2000 символів.';
        return;
    }
    const editing = editId;
    mutateChat(async () => {
        await apiRequest(chatPath('/messages' + (editing ? '/' + editing : '')), editing ? 'PUT' : 'POST', { content });
        resetCompose();
    });
});

cancelEdit.addEventListener('click', resetCompose);
window.addEventListener('pageshow', () => {
    active = true;
    refresh();
});
window.addEventListener('pagehide', () => {
    active = false;
    clearTimeout(timer);
    activeChat.hidden = true;
    currentChat = null;
    chatList.replaceChildren();
    historyPanel.replaceChildren();
    listSignature = '';
    chatSignature = '';
    actionSignature = '';
    resetCompose();
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else refresh();
});
