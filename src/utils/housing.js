const types = { housing_type: ['apartment', 'house'], room_type: ['private', 'shared'] };
const labels = {
    title: 'назва', description: 'опис', city: 'місто', district: 'район',
    housing_type: 'тип житла', room_type: 'тип кімнати', monthly_price: 'місячна ціна',
    total_rooms: 'кількість кімнат', available_places: 'вільні місця',
    available_from: 'дата доступності', utilities_included: 'комунальні послуги'
};
const textLimits = { title: 150, description: 3000, city: 100, district: 100 };
const pricePattern = /^\d{1,8}(?:\.\d{1,2})?$/;
const publicationFields = Object.keys(labels);

function validDate(value) {
    if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function listingValues(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Надішли поля оголошення у форматі JSON.');
    return Object.entries(body).map(([field, value]) => {
        if (!Object.hasOwn(labels, field)) throw new Error('Запит містить поле, яке тут не можна редагувати.');
        if (value === null) return [field, null];
        if (Object.hasOwn(textLimits, field)) {
            if (typeof value === 'string' && !value.includes('\0') && Array.from(value.trim()).length <= textLimits[field]) {
                return [field, value.trim() || null];
            }
            throw new Error('Поле «' + labels[field] + '» має містити до ' + textLimits[field] + ' символів.');
        }
        const valid = Object.hasOwn(types, field) ? types[field].includes(value)
            : field === 'monthly_price' ? ['string', 'number'].includes(typeof value) && pricePattern.test(String(value))
            : field === 'available_from' ? validDate(value)
            : field === 'utilities_included' ? typeof value === 'boolean'
            : Number.isInteger(value) && value >= 1 && value <= 32767;
        if (!valid) throw new Error('Перевір поле «' + labels[field] + '».');
        return [field, value];
    });
}

function missingFields(listing) {
    return publicationFields.filter(field => listing[field] == null
        || (Object.hasOwn(textLimits, field) && !listing[field].trim())).map(field => labels[field]);
}

function searchFilters(query) {
    const filters = [];
    const prices = {};
    for (const [key, value] of Object.entries(query)) {
        if (typeof value !== 'string') throw new Error('Передай одне значення для кожного фільтра.');
        const text = value.trim();
        if (!text) continue;
        if ((key === 'city' || key === 'district') && Array.from(text).length <= 100 && !text.includes('\0')) {
            filters.push(['LOWER(l.' + key + ') = LOWER(?)', text]);
        } else if (Object.hasOwn(types, key) && types[key].includes(text)) {
            filters.push(['l.' + key + ' = ?', text]);
        } else if ((key === 'minPrice' || key === 'maxPrice') && pricePattern.test(text)) {
            prices[key] = Number(text);
            filters.push(['l.monthly_price ' + (key === 'minPrice' ? '>=' : '<=') + ' ?', text]);
        } else {
            throw new Error('Перевір значення фільтрів пошуку.');
        }
    }
    if (prices.minPrice > prices.maxPrice) throw new Error('Мінімальна ціна не може перевищувати максимальну.');
    return filters;
}

module.exports = { listingValues, missingFields, searchFilters };
