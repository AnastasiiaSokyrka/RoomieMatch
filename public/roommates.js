const roommatePage = document.querySelector('[data-roommates]');
const roommateStatus = document.querySelector('#roommate-status');
const roommateError = document.querySelector('#roommate-error');
const roommateAccount = document.querySelector('#roommate-account');
const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const percent = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const genderLabels = { female: 'Жіноча', male: 'Чоловіча', not_specified: 'Не зазначено' };
const occupationLabels = {
    student: 'Навчається', employed: 'Працює', student_employed: 'Навчається і працює',
    unemployed: 'Не працює', other: 'Інше'
};
const housingLabels = { any: 'Без обмежень', apartment: 'Квартира', house: 'Будинок' };
const roomLabels = { any: 'Без обмежень', private: 'Окрема', shared: 'Спільна' };
const habitLabels = {
    smoking: ['Куріння', { none: 'Не курить', outside: 'Лише надворі', inside: 'У приміщенні' }],
    has_pets: ['Домашні тварини', { true: 'Є', false: 'Немає' }],
    cleaning_frequency: ['Прибирання', { daily: 'Щодня', several_weekly: 'Кілька разів на тиждень', weekly: 'Раз на тиждень' }],
    guest_frequency: ['Гості', { rarely: 'Рідко', sometimes: 'Іноді', often: 'Часто' }],
    overnight_guests: ['Гості з ночівлею', { never: 'Ніколи', sometimes: 'Іноді', often: 'Часто' }],
    sleep_schedule: ['Режим сну', { early: 'Ранній', late: 'Пізній', variable: 'Змінний' }],
    noise_frequency: ['Шум', { rarely: 'Рідко', sometimes: 'Іноді', often: 'Часто' }],
    personal_space: ['Важливість особистого простору'],
    sociability: ['Комунікабельність'],
    expense_sharing: ['Побутові витрати', { equal_split: 'Ділить порівну', per_purchase: 'Домовляється щодо кожної покупки', separate: 'Оплачує окремо' }]
};

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function photoFor(person) {
    const fallback = element('div', Array.from(person.display_name.trim())[0]?.toLocaleUpperCase('uk') ?? '', 'roommate-placeholder');
    fallback.setAttribute('aria-hidden', 'true');
    if (!person.photo_url) return fallback;

    const image = element('img', undefined, 'roommate-photo');
    image.alt = 'Фото профілю';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.replaceWith(fallback), { once: true });
    image.src = person.photo_url;
    return image;
}

function budgetFor(person) {
    return money.format(person.budget_min) + ' – ' + money.format(person.budget_max) + ' / міс.';
}

function appendCompatibility(parent, compatibility) {
    parent.append(
        element('p', percent.format(compatibility.percentage) + '% сумісності', 'roommate-score'),
        element('p', compatibility.explanation.matches),
        element('p', compatibility.explanation.differences)
    );
}

function renderCard(person) {
    const card = element('article', undefined, 'card roommate-card');
    const link = element('a', 'Переглянути профіль', 'button button--outline');
    link.href = '/roommate.html?id=' + encodeURIComponent(person.id);
    link.setAttribute('aria-label', 'Переглянути профіль: ' + person.display_name);
    card.append(photoFor(person), element('h2', person.display_name),
        element('p', person.age + ' р. · ' + person.city, 'muted'), element('p', budgetFor(person)));
    appendCompatibility(card, person.compatibility);
    card.append(link, favoriteControl('profiles', person.id));
    return card;
}

function detailsList(entries) {
    const list = element('dl', undefined, 'profile-grid profile-summary');
    for (const [label, value] of entries) list.append(element('dt', label), element('dd', value));
    return list;
}

function renderDetail(person) {
    const details = document.querySelector('#roommate-details');
    document.querySelector('#page-title').textContent = person.display_name;
    details.append(photoFor(person), detailsList([
        ['Вік', person.age + ' р.'], ['Місто', person.city], ['Стать', genderLabels[person.gender]],
        ['Зайнятість', occupationLabels[person.occupation_status] ?? 'Не зазначено'], ['Бюджет', budgetFor(person)],
        ['Бажане житло', housingLabels[person.preferred_housing_type]], ['Бажана кімната', roomLabels[person.preferred_room_type]]
    ]));
    if (person.bio) details.append(element('h2', 'Про себе'), element('p', person.bio, 'roommate-bio'));

    details.append(element('h2', 'Побутові звички'), detailsList(Object.entries(habitLabels).map(([key, [label, labels]]) => {
        const value = person.habits[key];
        return [label, labels ? labels[value] : value + ' / 5'];
    })));

    details.append(element('h2', 'Побутова сумісність'));
    appendCompatibility(details, person.compatibility);
    details.append(detailsList(person.compatibility.criteria.map(({ label, score, weight }) => [
        label, percent.format(score) + '% · вага ' + weight + '%'
    ])));
    details.append(favoriteControl('profiles', person.id), requestForm('roommate', person.id),
        blockControl(person.id, false, () => location.replace('/roommates.html')));
    details.hidden = false;
}

function reportRoommateError(error) {
    if (error.status === 401) location.replace('/login.html');
    else roommateError.textContent = error.message;
}

if (roommatePage.dataset.roommates === 'search') {
    const form = document.querySelector('#roommate-filters');
    const button = form.querySelector('button');
    const results = document.querySelector('#roommate-results');

    async function search() {
        if (button.disabled) return;
        button.disabled = true;
        roommateStatus.textContent = 'Завантажуємо рекомендації…';
        roommateError.textContent = '';
        roommateAccount.hidden = true;
        results.replaceChildren();

        try {
            const query = new URLSearchParams(new FormData(form));
            const { roommates, completion } = await apiRequest('/api/roommates?' + query);
            if (!completion.ready) {
                roommateStatus.textContent = 'Заповни особисті дані, звички та побажання, щоб отримати рекомендації.';
                roommateAccount.hidden = false;
            } else if (!roommates.length) {
                roommateStatus.textContent = 'За цими фільтрами співмешканців не знайдено.';
            } else {
                roommateStatus.textContent = 'Знайдено профілів: ' + roommates.length + '.';
                results.append(...roommates.map(renderCard));
            }
        } catch (error) {
            roommateStatus.textContent = '';
            reportRoommateError(error);
        } finally {
            button.disabled = false;
        }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        search();
    });
    window.addEventListener('pageshow', search);
} else {
    window.addEventListener('pageshow', async () => {
        const details = document.querySelector('#roommate-details');
        details.hidden = true;
        details.replaceChildren();
        document.querySelector('#page-title').textContent = 'Профіль співмешканця';
        roommateStatus.textContent = 'Завантажуємо профіль…';
        roommateError.textContent = '';
        roommateAccount.hidden = true;
        const id = new URLSearchParams(location.search).get('id');
        try {
            const { roommate } = await apiRequest('/api/roommates/' + encodeURIComponent(id ?? '0'));
            renderDetail(roommate);
        } catch (error) {
            reportRoommateError(error);
            if (error.status === 404) roommateAccount.hidden = false;
        } finally {
            roommateStatus.textContent = '';
        }
    });
}
