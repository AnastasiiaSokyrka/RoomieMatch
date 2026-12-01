const housingPage = document.querySelector('[data-housing]');
const housingStatus = document.querySelector('#housing-status');
const housingError = document.querySelector('#housing-error');
const housingId = new URLSearchParams(location.search).get('id');
const housingBase = '/api/housing';
const housingMoney = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const statusLabels = { draft: 'Чернетка', active: 'Опубліковано', paused: 'Призупинено', closed: 'Закрито' };
const housingTypes = { apartment: 'Квартира', house: 'Будинок' };
const roomTypes = { private: 'Окрема кімната', shared: 'Спільна кімната' };
const statusActions = {
    draft: [['active', 'Опублікувати'], ['closed', 'Закрити']],
    active: [['paused', 'Призупинити'], ['closed', 'Закрити']],
    paused: [['active', 'Опублікувати знову'], ['closed', 'Закрити']],
    closed: []
};

function node(tag, text, className) {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
}

function button(text, handler) {
    const control = node('button', text, 'button button--outline');
    control.type = 'button';
    control.addEventListener('click', handler);
    return control;
}

function link(text, href) {
    const control = node('a', text, 'button button--outline');
    control.href = href;
    return control;
}

function showHousingError(area, error) {
    if (error.status === 401) location.replace('/login.html');
    else area.textContent = error.message;
}

function priceText(listing) {
    return listing.monthly_price == null ? 'Ціну не зазначено'
        : housingMoney.format(listing.monthly_price) + ' / міс. за людину';
}

function utilitiesText(value) {
    return value == null ? 'Не зазначено' : value ? 'Включено' : 'Не включено';
}

function listingPhoto(photo, position) {
    const fallback = node('div', 'Без фото', 'housing-photo-fallback');
    if (!photo) return fallback;
    const image = node('img', undefined, 'housing-photo');
    image.alt = 'Фото житла ' + position;
    image.loading = 'lazy';
    image.addEventListener('error', () => image.replaceWith(fallback), { once: true });
    image.src = photo.image_url;
    return image;
}

function renderStatusActions(target, listing, changeStatus) {
    for (const [status, label] of statusActions[listing.status]) {
        target.append(button(label, () => {
            if (status !== 'closed' || window.confirm('Закрити оголошення остаточно?')) changeStatus(status);
        }));
    }
}

function renderListingCard(listing, own, refresh) {
    const card = node('article', undefined, 'card roommate-card');
    const place = [listing.city, listing.district].filter(Boolean).join(' · ');
    card.append(listingPhoto(listing.photos[0], 1),
        node('h2', listing.title ?? 'Оголошення без назви'),
        node('p', place || 'Місце не зазначено', 'muted'), node('p', priceText(listing), 'roommate-score'),
        node('p', roomTypes[listing.room_type] ?? 'Тип кімнати не зазначено'),
        node('p', 'Вільні місця: ' + (listing.available_places ?? 'не зазначено')),
        node('p', 'Комунальні послуги: ' + utilitiesText(listing.utilities_included)));
    const actions = node('div', undefined, 'actions');
    if (own) {
        card.append(node('p', statusLabels[listing.status], 'muted'));
        actions.append(link('Редагувати', '/listing-editor.html?id=' + encodeURIComponent(listing.id)));
        renderStatusActions(actions, listing, async status => {
            for (const control of actions.querySelectorAll('button')) control.disabled = true;
            housingError.textContent = '';
            try {
                await apiRequest(housingBase + '/mine/' + listing.id + '/status', 'PUT', { status });
                window.dispatchEvent(new Event('navigation-counts-changed'));
                await refresh();
            } catch (error) {
                showHousingError(housingError, error);
                for (const control of actions.querySelectorAll('button')) control.disabled = false;
            }
        });
    }
    actions.append(link('Переглянути', '/listing.html?id=' + encodeURIComponent(listing.id)));
    card.append(actions);
    if (!listing.is_owner) card.append(favoriteControl('listings', listing.id));
    return card;
}

const mode = housingPage.dataset.housing;
if (mode === 'search' || mode === 'mine') {
    const form = document.querySelector('#housing-search');
    const results = document.querySelector('#housing-results');
    const submit = form?.querySelector('button');
    let pending = false;

    async function loadListings() {
        if (pending) return;
        pending = true;
        if (submit) submit.disabled = true;
        housingStatus.textContent = 'Завантажуємо оголошення…';
        housingError.textContent = '';
        results.replaceChildren();
        try {
            const suffix = form ? '?' + new URLSearchParams(new FormData(form)) : '/mine';
            const { listings } = await apiRequest(housingBase + suffix);
            housingStatus.textContent = listings.length ? 'Оголошень: ' + listings.length
                : form ? 'За цими фільтрами житла не знайдено.' : 'У тебе ще немає оголошень.';
            for (const listing of listings) results.append(renderListingCard(listing, !form, loadListings));
        } catch (error) {
            housingStatus.textContent = '';
            showHousingError(housingError, error);
        } finally {
            if (submit) submit.disabled = false;
            pending = false;
        }
    }

    form?.addEventListener('submit', event => {
        event.preventDefault();
        loadListings();
    });
    window.addEventListener('pageshow', loadListings);
}

if (mode === 'detail') {
    window.addEventListener('pageshow', async () => {
        const details = document.querySelector('#housing-detail');
        details.hidden = true;
        details.replaceChildren();
        housingStatus.textContent = 'Завантажуємо оголошення…';
        housingError.textContent = '';
        try {
            const { listing } = await apiRequest(housingBase + '/' + encodeURIComponent(housingId ?? '0'));
            document.querySelector('#page-title').textContent = listing.title ?? 'Оголошення без назви';
            const gallery = node('div', undefined, 'housing-gallery');
            for (const [index, photo] of listing.photos.entries()) gallery.append(listingPhoto(photo, index + 1));
            if (!listing.photos.length) gallery.append(listingPhoto(null));
            const characteristics = node('dl', undefined, 'profile-grid profile-summary');
            for (const [label, value] of [
                ['Місто', listing.city], ['Район', listing.district], ['Місячна ціна', priceText(listing)],
                ['Тип житла', housingTypes[listing.housing_type]], ['Тип кімнати', roomTypes[listing.room_type]],
                ['Кімнат', listing.total_rooms], ['Вільних місць', listing.available_places],
                ['Доступно з', listing.available_from], ['Комунальні послуги', utilitiesText(listing.utilities_included)]
            ]) characteristics.append(node('dt', label), node('dd', value ?? 'Не зазначено'));
            details.append(gallery, characteristics);
            if (listing.description) details.append(node('h2', 'Опис'), node('p', listing.description, 'roommate-bio'));
            if (!listing.is_owner) {
                details.append(favoriteControl('listings', listing.id), requestForm('housing', listing.id),
                    blockControl(listing.owner_id, false, () => location.replace('/housing.html')));
            }
            details.hidden = false;
        } catch (error) {
            showHousingError(housingError, error);
        } finally {
            housingStatus.textContent = '';
        }
    });
}

if (mode === 'editor') {
    const editor = document.querySelector('#housing-editor');
    const form = document.querySelector('#housing-form');
    const upload = document.querySelector('#housing-upload');
    const file = document.querySelector('#housing-file');
    const gallery = document.querySelector('#housing-photo-list');
    const actions = document.querySelector('#listing-actions');
    const notice = document.querySelector('#housing-edit-notice');
    const errorArea = document.querySelector('#housing-edit-error');
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    let listing;
    let busy = false;

    function endpoint(suffix = '') {
        return housingBase + '/mine/' + encodeURIComponent(listing.id) + suffix;
    }

    function fileOk(image) {
        if (image && allowedTypes.includes(image.type) && image.size <= 5 * 1024 * 1024) return true;
        errorArea.textContent = 'Вибери JPEG, PNG або WebP розміром до 5 МБ.';
        return false;
    }

    async function run(work) {
        if (busy) return;
        busy = true;
        const previouslyEnabled = [...editor.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')];
        for (const control of previouslyEnabled) control.disabled = true;
        errorArea.textContent = '';
        notice.textContent = 'Зберігаємо…';
        try {
            notice.textContent = await work() ?? '';
        } catch (error) {
            notice.textContent = '';
            showHousingError(errorArea, error);
        } finally {
            for (const control of previouslyEnabled) {
                if (control.isConnected) control.disabled = false;
            }
            upload.querySelector('button').disabled = (listing?.photos.length ?? 0) >= 5;
            busy = false;
        }
    }

    function renderEditor({ populate = false } = {}) {
        document.querySelector('#page-title').textContent = listing ? 'Редагування оголошення' : 'Нове оголошення';
        form.querySelector('button').textContent = listing?.status === 'draft' || !listing
            ? 'Зберегти чернетку' : 'Зберегти зміни';
        actions.replaceChildren();
        gallery.replaceChildren();
        document.querySelector('#housing-photos').hidden = !listing;
        if (!listing) return;

        if (populate) {
            for (const control of form.elements) {
                if (control.name) control.value = listing[control.name] ?? '';
            }
        }
        actions.append(node('p', statusLabels[listing.status], 'muted'));
        renderStatusActions(actions, listing, status => run(async () => {
            if (Object.entries(readForm()).some(([key, value]) => String(value ?? '') !== String(listing[key] ?? '')
                && !(key === 'monthly_price' && value !== null && Number(value) === Number(listing[key])))) {
                throw new Error('Спочатку збережи зміни в полях оголошення.');
            }
            ({ listing } = await apiRequest(endpoint('/status'), 'PUT', { status }));
            window.dispatchEvent(new Event('navigation-counts-changed'));
            renderEditor();
            return 'Статус оновлено.';
        }));

        for (const [index, photo] of listing.photos.entries()) {
            const tile = node('div', undefined, 'housing-photo-tile');
            const photoPath = '/photos/' + photo.id;
            tile.append(listingPhoto(photo, index + 1));
            const input = node('input');
            input.type = 'file';
            input.accept = allowedTypes.join(',');
            input.hidden = true;
            input.addEventListener('change', () => {
                const image = input.files[0];
                if (!image) return;
                input.value = '';
                if (!fileOk(image)) return;
                run(async () => {
                    ({ listing } = await apiRequest(endpoint(photoPath), 'PUT', image));
                    renderEditor();
                    return 'Фото замінено.';
                });
            });
            const manage = node('div', undefined, 'actions');
            manage.append(button('Замінити', () => input.click()), button('Видалити', () => run(async () => {
                await apiRequest(endpoint(photoPath), 'DELETE');
                ({ listing } = await apiRequest(endpoint()));
                renderEditor();
                return 'Фото видалено.';
            })));
            for (const [delta, label] of [[-1, 'Раніше'], [1, 'Пізніше']]) {
                if (!listing.photos[index + delta]) continue;
                manage.append(button(label, () => run(async () => {
                    const ids = listing.photos.map(item => item.id);
                    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
                    ({ listing } = await apiRequest(endpoint('/photos/order'), 'PUT', { photo_ids: ids }));
                    renderEditor();
                    return 'Порядок оновлено.';
                })));
            }
            tile.append(input, manage);
            gallery.append(tile);
        }
        upload.querySelector('button').disabled = listing.photos.length >= 5;
    }

    function readForm() {
        return Object.fromEntries([...form.elements].filter(control => control.name).map(control => {
            let value = control.value || null;
            if (value !== null && Object.hasOwn(control.dataset, 'number')) value = Number(value);
            if (control.name === 'utilities_included' && value !== null) value = value === 'true';
            if (typeof value === 'string') value = value.trim() || null;
            return [control.name, value];
        }));
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        const values = readForm();
        run(async () => {
            const created = !listing;
            ({ listing } = await apiRequest(created ? housingBase : endpoint(), created ? 'POST' : 'PUT', values));
            if (created) history.replaceState(null, '', '/listing-editor.html?id=' + encodeURIComponent(listing.id));
            renderEditor({ populate: true });
            return 'Оголошення збережено.';
        });
    });

    upload.addEventListener('submit', event => {
        event.preventDefault();
        const image = file.files[0];
        if (!fileOk(image)) return;
        run(async () => {
            ({ listing } = await apiRequest(endpoint('/photos'), 'POST', image));
            upload.reset();
            renderEditor();
            return 'Фото додано.';
        });
    });

    window.addEventListener('pageshow', async () => {
        try {
            const id = new URLSearchParams(location.search).get('id');
            if (id) ({ listing } = await apiRequest(housingBase + '/mine/' + encodeURIComponent(id)));
            else await apiRequest('/api/auth/me');
            renderEditor({ populate: true });
            editor.hidden = false;
        } catch (error) {
            showHousingError(housingError, error);
        } finally {
            housingStatus.textContent = '';
        }
    });
}
