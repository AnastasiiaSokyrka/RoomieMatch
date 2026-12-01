const { Router } = require('express');
const pool = require('../db.cjs');
const { requireAuth } = require('../middleware/auth');
const { calculateCompatibility } = require('../utils/compatibility');
const { profileFields, questionnaireFields, questionnaireJoins, readProfileState } = require('../utils/profile-state');
const { photoName, urlPrefix, sendProfilePhoto } = require('../utils/profile-photo');

const genderCodes = ['female', 'male', 'not_specified'];
const filterPatterns = {
    minAge: /^\d{1,4}$/, maxAge: /^\d{1,4}$/,
    minBudget: /^\d{1,8}(?:\.\d{1,2})?$/, maxBudget: /^\d{1,8}(?:\.\d{1,2})?$/
};

function parseFilters(query) {
    const filters = {};
    for (const [key, value] of Object.entries(query)) {
        if (typeof value !== 'string') throw new Error('Передай лише одне значення для кожного фільтра.');
        const trimmed = value.trim();
        if (!trimmed) continue;

        if (key === 'city') {
            if (Array.from(trimmed).length > 100 || trimmed.includes('\0')) throw new Error('Вкажи коректну назву міста.');
            filters.city = trimmed;
        } else if (key === 'gender') {
            if (!genderCodes.includes(trimmed)) throw new Error('Вибери допустиме значення статі.');
            filters.gender = trimmed;
        } else if (Object.hasOwn(filterPatterns, key) && filterPatterns[key].test(trimmed)) {
            filters[key] = Number(trimmed);
        } else {
            throw new Error('Перевір значення фільтрів віку та бюджету.');
        }
    }

    if (filters.minAge > filters.maxAge || filters.minBudget > filters.maxBudget) {
        throw new Error('Мінімальне значення фільтра не може перевищувати максимальне.');
    }
    return filters;
}

function matchesGender(person, other) {
    return person.preferred_roommate_gender === 'any' || person.preferred_roommate_gender === other.gender;
}

function safePhotoName(url) {
    if (!url?.startsWith(urlPrefix)) return null;
    const name = url.slice(urlPrefix.length);
    return photoName.test(name) ? name : null;
}

function publicProfile(candidate, compatibility) {
    const {
        user_id: id, display_name, age, city, bio, photo_url, gender, occupation_status,
        budget_min, budget_max, preferred_housing_type, preferred_room_type
    } = candidate.profile;
    return {
        id, display_name, age, city, bio,
        photo_url: safePhotoName(photo_url) ? '/api/roommates/' + id + '/photo' : null,
        gender, occupation_status, budget_min, budget_max, preferred_housing_type, preferred_room_type,
        habits: candidate.habits,
        compatibility
    };
}

async function findRoommates(userId, filters = {}, id = null, db = pool) {
    const values = [userId];
    const conditions = [
        'p.user_id <> $1',
        'NOT EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = $1 AND b.blocked_id = p.user_id)',
        'NOT EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = p.user_id AND b.blocked_id = $1)'
    ];

    function filter(condition, value) {
        if (value == null) return;
        values.push(value);
        conditions.push(condition.replace('?', '$' + values.length));
    }

    if (Array.isArray(id)) filter('p.user_id = ANY(?::bigint[])', id);
    else filter('p.user_id = ?', id);
    filter('LOWER(p.city) = LOWER(?)', filters.city);
    filter('p.gender = ?', filters.gender);
    filter('p.budget_max >= ?', filters.minBudget);
    filter('p.budget_min <= ?', filters.maxBudget);

    // Один знімок БД для поточного профілю, кандидатів, анкет і блокувань.
    const { rows } = await db.query(
        'SELECT p.*, ' + questionnaireFields
        + ' FROM (SELECT ' + profileFields + ' FROM profiles) AS p ' + questionnaireJoins()
        + ' WHERE p.user_id = $1 OR (' + conditions.join(' AND ') + ') ORDER BY p.user_id',
        values
    );

    const now = new Date();
    const own = readProfileState(rows.find(row => row.user_id === userId), now);
    if (!own.completion.ready) return { completion: own.completion, roommates: [] };

    const roommates = [];
    for (const row of rows) {
        if (row.user_id === userId) continue;
        const candidate = readProfileState(row, now);
        const profile = candidate.profile;
        if (!candidate.completion.ready || profile.age < (filters.minAge ?? 0) || profile.age > (filters.maxAge ?? Infinity)
            || !matchesGender(own.profile, profile) || !matchesGender(profile, own.profile)) continue;
        const compatibility = calculateCompatibility(own, candidate);
        if (compatibility) roommates.push({ candidate, compatibility });
    }

    roommates.sort((a, b) => b.compatibility.percentage - a.compatibility.percentage);
    return { completion: own.completion, roommates };
}

function createRoommatesRouter() {
    const router = Router();
    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.get('/', async (req, res) => {
        let filters;
        try {
            filters = parseFilters(req.query);
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }

        const { roommates, completion } = await findRoommates(req.session.userId, filters);
        res.json({ roommates: roommates.map(({ candidate, compatibility }) => publicProfile(candidate, compatibility)), completion });
    });

    async function requireVisibleRoommate(req, res, next) {
        const { id } = req.params;
        if (/^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n) {
            const { roommates } = await findRoommates(req.session.userId, {}, id);
            if (roommates.length) {
                res.locals.roommate = roommates[0];
                return next();
            }
        }
        res.status(404).json({ error: 'Профіль недоступний. Перевір готовність своїх анкет у кабінеті.' });
    }

    router.get('/:id', requireVisibleRoommate, (req, res) => {
        const { candidate, compatibility } = res.locals.roommate;
        res.json({ roommate: publicProfile(candidate, compatibility) });
    });

    router.get('/:id/photo', requireVisibleRoommate, (req, res, next) => {
        const name = safePhotoName(res.locals.roommate.candidate.profile.photo_url);
        if (!name) return res.status(404).json({ error: 'Фото не знайдено.' });
        sendProfilePhoto(name, res, next);
    });

    return router;
}

module.exports = createRoommatesRouter;
module.exports.findRoommates = findRoommates;
module.exports.publicProfile = publicProfile;
