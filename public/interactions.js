const favoritesApi = '/api/favorites/';
const requestsApi = '/api/requests';
const favoriteCache = new Map();

function interactionNode(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function interactionButton(text, work, errorArea, className = 'button button--outline') {
    const button = interactionNode('button', text, className);
    button.type = 'button';
    button.addEventListener('click', async () => {
        button.disabled = true;
        errorArea.textContent = '';
        try {
            await work();
        } catch (error) {
            showInteractionError(errorArea, error);
        } finally {
            button.disabled = false;
        }
    });
    return button;
}

function showInteractionError(area, error) {
    if (error.status === 401) location.replace('/login.html');
    else area.textContent = error.message;
}

function favoriteIds(kind) {
    if (!favoriteCache.has(kind)) {
        favoriteCache.set(kind, apiRequest(favoritesApi + kind + '/ids').then(({ ids }) => new Set(ids)));
    }
    return favoriteCache.get(kind);
}

function favoriteControl(kind, id) {
    const panel = interactionNode('div', undefined, 'interaction-control');
    const error = interactionNode('p', '', 'error');
    error.setAttribute('role', 'alert');
    let ids;
    const button = interactionButton('Перевіряємо обране…', async () => {
        if (!ids) {
            favoriteCache.delete(kind);
            await load();
            return;
        }
        const saved = ids.has(id);
        await apiRequest(favoritesApi + kind + '/' + id, saved ? 'DELETE' : 'PUT');
        if (saved) ids.delete(id);
        else ids.add(id);
        update();
    }, error);
    button.classList.add('favorite-heart');
    function update() {
        const saved = ids.has(id);
        button.textContent = saved ? '♥ В обраному' : '♡ До обраного';
        button.setAttribute('aria-pressed', String(saved));
    }
    async function load() {
        ids = await favoriteIds(kind);
        update();
    }
    button.disabled = true;
    load().catch(err => {
        button.textContent = 'Повторити перевірку обраного';
        showInteractionError(error, err);
    }).finally(() => { button.disabled = false; });
    panel.append(button, error);
    return panel;
}

function requestForm(kind, id) {
    const section = interactionNode('section', undefined, 'profile-photo-editor');
    section.append(interactionNode('h2', kind === 'roommate' ? 'Запит на співмешкання' : 'Запит на житло'));
    const form = interactionNode('form');
    const label = interactionNode('label', 'Повідомлення (необов’язково)', 'field');
    const message = interactionNode('textarea');
    message.maxLength = 2000;
    message.rows = 3;
    label.append(message);
    const submit = interactionNode('button', 'Надіслати запит', 'button');
    submit.type = 'submit';
    const status = interactionNode('p', '');
    status.setAttribute('role', 'status');
    const error = interactionNode('p', '', 'error');
    error.setAttribute('role', 'alert');
    form.append(label, submit);
    section.append(form, status, error);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        error.textContent = '';
        try {
            await apiRequest(requestsApi + '/' + kind + '/' + id, 'POST', { message: message.value });
            window.dispatchEvent(new Event('navigation-counts-changed'));
            form.hidden = true;
            status.append('Запит надіслано. ');
            const link = interactionNode('a', 'Перейти до запитів');
            link.href = '/requests.html';
            status.append(link);
        } catch (err) {
            submit.disabled = false;
            showInteractionError(error, err);
        }
    });
    return section;
}

const interactionsPage = document.querySelector('[data-interactions]');
if (interactionsPage) {
    const pageStatus = document.querySelector('#interaction-status');
    const error = document.querySelector('#interaction-error');
    const requestLabels = {
        pending: 'Очікує відповіді', accepted: 'Прийнято', rejected: 'Відхилено', cancelled: 'Скасовано'
    };
    const dates = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' });
    const prices = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

    function renderFavorite(kind, { id, item }) {
        const card = interactionNode('article', undefined, 'interaction-card');
        if (item) {
            const profile = kind === 'profiles';
            const link = interactionNode('a', profile ? item.display_name : item.title);
            link.href = (profile ? '/roommate.html' : '/listing.html') + '?id=' + encodeURIComponent(id);
            const heading = interactionNode('h3');
            heading.append(link);
            const photo = profile ? item.photo_url : item.photos?.[0]?.image_url;
            if (photo) {
                const image = interactionNode('img', undefined, 'interaction-photo');
                image.src = photo;
                image.alt = profile ? 'Фото профілю' : 'Фото житла';
                image.addEventListener('error', () => image.remove(), { once: true });
                card.append(image);
            }
            card.append(heading, interactionNode('p', profile ? item.city + ' · ' + item.compatibility.percentage + '% сумісності'
                : item.city + ' · ' + prices.format(item.monthly_price) + ' / міс.'));
        } else {
            card.append(interactionNode('p', 'Збережений об’єкт зараз недоступний.'));
        }
        card.append(interactionButton('Прибрати з обраного', async () => {
            await apiRequest(favoritesApi + kind + '/' + id, 'DELETE');
            const list = card.parentElement;
            card.remove();
            if (!list.children.length) list.append(interactionNode('p', 'Тут поки нічого немає.'));
        }, error));
        return card;
    }

    function renderRequest(row) {
        const card = interactionNode('article', undefined, 'interaction-card');
        const title = row.kind === 'roommate' ? 'Запит на співмешкання' : 'Запит на житло';
        card.append(interactionNode('h3', title));
        if (row.listing_title) card.append(interactionNode('p', row.listing_title));
        if (row.other_name) card.append(interactionNode('p', row.other_name));
        card.append(interactionNode('p', requestLabels[row.status] + ' · ' + dates.format(new Date(row.created_at)), 'muted'));
        if (row.message) card.append(interactionNode('p', row.message, 'roommate-bio'));
        if (row.status === 'accepted' && row.conversation_id) {
            const chat = interactionNode('a', 'Відкрити чат', 'button button--outline');
            chat.href = '/messages.html?id=' + encodeURIComponent(row.conversation_id);
            card.append(chat);
        }
        if (row.status === 'pending') {
            const actions = interactionNode('div', undefined, 'actions');
            const options = row.outgoing ? [['cancelled', 'Скасувати']] : [['accepted', 'Прийняти'], ['rejected', 'Відхилити']];
            for (const [status, label] of options) {
                actions.append(interactionButton(label, async () => {
                    const controls = [...actions.querySelectorAll('button')];
                    for (const control of controls) control.disabled = true;
                    try {
                        await apiRequest(requestsApi + '/' + row.kind + '/' + row.id + '/status', 'PUT', { status });
                        window.dispatchEvent(new Event('navigation-counts-changed'));
                        await loadInteractions();
                    } finally {
                        for (const control of controls) control.disabled = false;
                    }
                }, error));
            }
            card.append(actions);
        }
        return card;
    }

    function renderList(selector, rows, render, empty) {
        const target = document.querySelector(selector);
        target.replaceChildren();
        if (!rows.length) target.append(interactionNode('p', empty));
        for (const row of rows) target.append(render(row));
    }

    async function loadInteractions() {
        pageStatus.textContent = 'Завантажуємо…';
        error.textContent = '';
        try {
            if (interactionsPage.dataset.interactions === 'favorites') {
                const kinds = ['profiles', 'listings'];
                const results = await Promise.all(kinds.map(kind => apiRequest(favoritesApi + kind)));
                kinds.forEach((kind, index) => renderList('#favorite-' + kind, results[index].favorites,
                    row => renderFavorite(kind, row), 'Тут поки нічого немає.'));
            } else {
                const { incoming, outgoing } = await apiRequest(requestsApi);
                renderList('#incoming-requests', incoming, renderRequest, 'Вхідних запитів поки немає.');
                renderList('#outgoing-requests', outgoing, renderRequest, 'Вихідних запитів поки немає.');
            }
        } catch (err) {
            showInteractionError(error, err);
        } finally {
            pageStatus.textContent = '';
        }
    }

    window.addEventListener('pageshow', loadInteractions);
}

window.addEventListener('pageshow', () => favoriteCache.clear());

function blockControl(id, blockedByMe, afterChange) {
    const panel = interactionNode('div', undefined, 'interaction-control');
    const error = interactionNode('p', '', 'error');
    error.setAttribute('role', 'alert');
    const label = blockedByMe ? 'Розблокувати' : 'Заблокувати користувача';
    panel.append(interactionButton(label, async () => {
        if (!blockedByMe && !window.confirm('Заблокувати користувача? Ви не бачитимете профілі й оголошення одне одного. Взаємні запити в очікуванні й записи в обраному буде прибрано, а чат залишиться лише для читання.')) return;
        await apiRequest('/api/blocks/' + encodeURIComponent(id), blockedByMe ? 'DELETE' : 'PUT');
        window.dispatchEvent(new Event('navigation-counts-changed'));
        await afterChange();
    }, error), error);
    return panel;
}

const blocksSection = document.querySelector('#blocked-users');
if (blocksSection) {
    const list = blocksSection.querySelector('[data-block-list]');
    const error = blocksSection.querySelector('[role="alert"]');

    async function loadBlocks() {
        blocksSection.hidden = false;
        if (location.hash === '#blocked-users') blocksSection.scrollIntoView();
        list.textContent = 'Завантажуємо…';
        error.textContent = '';
        try {
            const { blocked } = await apiRequest('/api/blocks');
            list.replaceChildren();
            if (!blocked.length) list.textContent = 'Ти ще нікого не заблокував(-ла).';
            for (const entry of blocked) {
                const row = interactionNode('div', undefined, 'interaction-card');
                row.append(interactionNode('p', 'Користувач №' + entry.id),
                    interactionNode('p', 'Заблоковано: ' + new Intl.DateTimeFormat('uk-UA').format(new Date(entry.created_at)), 'muted'),
                    blockControl(entry.id, true, loadBlocks));
                list.append(row);
            }
        } catch (err) {
            list.textContent = '';
            showInteractionError(error, err);
        }
    }

    document.querySelector('[data-account]').addEventListener('account-ready', loadBlocks);
    window.addEventListener('pagehide', () => { blocksSection.hidden = true; });
}
