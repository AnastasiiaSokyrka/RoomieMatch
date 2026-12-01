const habits = {
    smoking: ['none', 'outside', 'inside'],
    has_pets: [true, false],
    cleaning_frequency: ['daily', 'several_weekly', 'weekly'],
    guest_frequency: ['rarely', 'sometimes', 'often'],
    overnight_guests: ['never', 'sometimes', 'often'],
    sleep_schedule: ['early', 'late', 'variable'],
    noise_frequency: ['rarely', 'sometimes', 'often'],
    personal_space: [1, 2, 3, 4, 5],
    sociability: [1, 2, 3, 4, 5],
    expense_sharing: ['equal_split', 'per_purchase', 'separate']
};

const preferences = {
    smoking_preference: ['any', 'no_inside', 'non_smoker'],
    pets_preference: ['any', 'no_pets', 'has_pets'],
    cleaning_preference: ['any', 'weekly', 'several_weekly', 'daily'],
    guests_preference: ['any', 'rarely', 'sometimes'],
    overnight_preference: ['any', 'never', 'sometimes'],
    sleep_preference: ['any', 'early', 'late', 'variable']
};

const requiredPairs = Object.keys(preferences).map(answer => [
    answer, answer.replace(/_preference$/, '_required')
]);
const requiredFlags = Object.fromEntries(requiredPairs.map(([, flag]) => [flag, [true, false]]));

function validateAnswers(table, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return 'Надішли відповіді у форматі JSON.';
    }

    const answers = table === 'habits' ? habits : preferences;
    for (const [field, value] of Object.entries(input)) {
        if (Object.hasOwn(answers, field)) {
            if (value !== null && !answers[field].includes(value)) {
                return 'Недопустима відповідь для поля «' + field + '».';
            }
        } else if (!Object.hasOwn(requiredFlags, field) || table !== 'preferences') {
            return 'Запит містить поле, яке тут не можна редагувати.';
        } else if (!requiredFlags[field].includes(value)) {
            return 'Прапорець «' + field + '» має бути логічним значенням.';
        }
    }
}

function validateRequired(state) {
    for (const [answer, flag] of requiredPairs) {
        if (state[flag] && (state[answer] == null || state[answer] === 'any')) {
            return 'Для обов’язкової вимоги «' + answer + '» вибери конкретну відповідь або зніми прапорець.';
        }
    }
}

module.exports = { habits, preferences, validateAnswers, validateRequired };
