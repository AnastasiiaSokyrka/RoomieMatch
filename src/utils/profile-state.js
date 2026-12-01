const { ageFromDate } = require('./profile');
const { habits, preferences } = require('./questionnaires');

const profileFields = "user_id, display_name, to_char(birth_date, 'YYYY-MM-DD') AS birth_date, city, gender, "
    + 'preferred_roommate_gender, bio, photo_url, occupation_status, budget_min, budget_max, '
    + 'preferred_housing_type, preferred_room_type';

const questionnaireFields = "(to_jsonb(h) - 'user_id') AS habits, (to_jsonb(pref) - 'user_id') AS preferences";
function questionnaireJoins(ownerColumn = 'p.user_id') {
    return ' LEFT JOIN habits h ON h.user_id = ' + ownerColumn
        + ' LEFT JOIN preferences pref ON pref.user_id = ' + ownerColumn + ' ';
}

function readProfileState(row, today = new Date()) {
    const { habits: habitsRow, preferences: preferencesRow, ...fields } = row ?? {};
    const profile = fields.user_id ? { ...fields, age: ageFromDate(fields.birth_date, today) } : null;
    const personal = Boolean(profile?.display_name?.trim() && profile.city?.trim()
        && profile.age >= 18 && profile.budget_min != null && profile.budget_max != null);
    const habitsComplete = Object.keys(habits).every(field => habitsRow?.[field] != null);
    const preferencesComplete = Object.keys(preferences).every(field => preferencesRow?.[field] != null);
    return {
        profile,
        habits: habitsRow,
        preferences: preferencesRow,
        completion: {
            personal, habits: habitsComplete, preferences: preferencesComplete,
            ready: personal && habitsComplete && preferencesComplete
        }
    };
}

module.exports = { profileFields, questionnaireFields, questionnaireJoins, readProfileState };
