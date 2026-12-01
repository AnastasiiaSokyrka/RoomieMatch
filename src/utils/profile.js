const enumValues = {
    gender: ['not_specified', 'female', 'male'],
    preferred_roommate_gender: ['any', 'female', 'male'],
    occupation_status: [null, 'student', 'employed', 'student_employed', 'unemployed', 'other'],
    preferred_housing_type: ['any', 'apartment', 'house'],
    preferred_room_type: ['any', 'private', 'shared']
};

function ageFromDate(date, today = new Date()) {
    if (!date) return null;
    const [year, month, day] = date.split('-').map(Number);
    const beforeBirthday = today.getUTCMonth() + 1 < month
        || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day);
    return today.getUTCFullYear() - year - Number(beforeBirthday);
}

function parseBirthDate(value) {
    if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error('Вкажи дату народження у форматі РРРР-ММ-ДД.');
    }
    const date = new Date(value + 'T00:00:00Z');
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new Error('Вкажи дійсну дату народження.');
    }
    if (ageFromDate(value) < 18) throw new Error('Користувачеві має виповнитися 18 років.');
    return value;
}

function parseBudget(value) {
    if ((typeof value !== 'number' && typeof value !== 'string')
        || !/^\d{1,8}(\.\d{1,2})?$/.test(String(value))) {
        throw new Error('Бюджет має бути від 0 до 99 999 999,99 грн, до двох знаків після коми.');
    }
    return String(value);
}

function parseText(value, label, maxLength) {
    if (typeof value !== 'string' || value.includes('\0') || Array.from(value.trim()).length > maxLength) {
        throw new Error(label + ' має містити до ' + maxLength + ' символів.');
    }
    return value.trim() || null;
}

const validators = new Map([
    ['display_name', value => parseText(value, 'Ім’я', 100)],
    ['city', value => parseText(value, 'Назва міста', 100)],
    ['bio', value => parseText(value, 'Опис', 2000)],
    ['birth_date', parseBirthDate],
    ['budget_min', parseBudget],
    ['budget_max', parseBudget],
    ...Object.entries(enumValues).map(([field, options]) => [field, value => {
        if (!options.includes(value)) throw new Error('Вибери допустимий варіант зі списку.');
        return value;
    }])
]);

function validateProfile(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Надішли поля профілю у форматі JSON.');
    }

    return Object.entries(body).map(([field, value]) => {
        if (!validators.has(field)) throw new Error('Запит містить поле, яке тут не можна редагувати.');
        const optional = !Object.hasOwn(enumValues, field);
        const normalized = optional && (value === '' || value === null) ? null : validators.get(field)(value);
        return [field, normalized];
    });
}

module.exports = { validateProfile, ageFromDate };
