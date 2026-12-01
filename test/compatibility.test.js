const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCompatibility, directionalScore } = require('../src/utils/compatibility');

const a = {
    habits: {
        smoking: 'none', has_pets: false, cleaning_frequency: 'daily', guest_frequency: 'rarely',
        overnight_guests: 'never', sleep_schedule: 'early', noise_frequency: 'rarely',
        personal_space: 5, sociability: 1, expense_sharing: 'equal_split'
    },
    preferences: {
        smoking_preference: 'no_inside', pets_preference: 'no_pets', cleaning_preference: 'weekly',
        guests_preference: 'sometimes', overnight_preference: 'sometimes', sleep_preference: 'early'
    }
};

const b = {
    habits: {
        smoking: 'outside', has_pets: true, cleaning_frequency: 'weekly', guest_frequency: 'sometimes',
        overnight_guests: 'sometimes', sleep_schedule: 'variable', noise_frequency: 'sometimes',
        personal_space: 4, sociability: 3, expense_sharing: 'per_purchase'
    },
    preferences: {
        smoking_preference: 'non_smoker', pets_preference: 'no_pets', cleaning_preference: 'daily',
        guests_preference: 'rarely', overnight_preference: 'never', sleep_preference: 'any'
    }
};

test('T03: точні ваги, десять оцінок, 85% та симетричність', () => {
    const result = calculateCompatibility(a, b);
    assert.deepEqual(result.criteria.map(row => row.weight), [15, 10, 15, 10, 10, 10, 10, 10, 5, 5]);
    assert.equal(result.criteria.reduce((sum, row) => sum + row.weight, 0), 100);
    assert.deepEqual(result.criteria.map(row => row.score), [100, 75, 100, 100, 100, 87.5, 50, 75, 50, 75]);
    assert.equal(result.percentage, 85);
    assert.deepEqual(result, calculateCompatibility(b, a));
});

const tables = {
    smoking: [['none', 'outside', 'inside'], { no_inside: [100, 100, 0], non_smoker: [100, 50, 0] }],
    pets: [[true, false], { no_pets: [50, 100], has_pets: [100, 50] }],
    cleaning: [['weekly', 'several_weekly', 'daily'], { weekly: [100, 100, 100], several_weekly: [50, 100, 100], daily: [0, 50, 100] }],
    guests: [['often', 'rarely', 'sometimes'], { rarely: [0, 100, 50], sometimes: [50, 100, 100] }],
    overnight: [['often', 'never', 'sometimes'], { never: [0, 100, 50], sometimes: [50, 100, 100] }],
    sleep: [['variable', 'late', 'early'], { early: [75, 50, 100], late: [75, 100, 50], variable: [100, 75, 75] }]
};

for (const [key, [habits, preferences]] of Object.entries(tables)) {
    test('Спрямовані оцінки та any: ' + key, () => {
        for (const [preference, scores] of Object.entries(preferences)) {
            assert.deepEqual(habits.map(habit => directionalScore(key, preference, habit)), scores);
        }
        for (const habit of habits) assert.equal(directionalScore(key, 'any', habit), 100);
    });
}

test('Обов’язкові вимоги обох учасників перевіряються окремо', () => {
    const first = structuredClone(a);
    const second = structuredClone(b);
    first.preferences.pets_required = true;
    assert.equal(calculateCompatibility(first, second), null);
    first.preferences.pets_required = false;
    second.preferences.pets_preference = 'has_pets';
    second.preferences.pets_required = true;
    assert.equal(calculateCompatibility(first, second), null);
    second.preferences.pets_preference = 'no_pets';
    assert.equal(calculateCompatibility(first, second).percentage, 85);
});

test('Усі пари шкал 1–5, шум, витрати та межі результату', () => {
    const first = structuredClone(a);
    const second = structuredClone(b);
    for (let x = 1; x <= 5; x++) {
        for (let y = 1; y <= 5; y++) {
            for (const key of ['personal_space', 'sociability']) {
                first.habits[key] = x;
                second.habits[key] = y;
            }
            const result = calculateCompatibility(first, second);
            for (const key of ['personal_space', 'sociability']) {
                assert.equal(result.criteria.find(row => row.key === key).score, [100, 75, 50, 25, 0][Math.abs(x - y)]);
            }
            assert(result.percentage >= 0 && result.percentage <= 100);
        }
    }

    const spending = ['equal_split', 'per_purchase', 'separate'];
    const spendingExpected = [[100, 75, 0], [75, 100, 75], [0, 75, 100]];
    const noise = ['rarely', 'sometimes', 'often'];
    for (let x = 0; x < 3; x++) {
        for (let y = 0; y < 3; y++) {
            first.habits.expense_sharing = spending[x];
            second.habits.expense_sharing = spending[y];
            first.habits.noise_frequency = noise[x];
            second.habits.noise_frequency = noise[y];
            const result = calculateCompatibility(first, second);
            assert.equal(result.criteria.find(row => row.key === 'expense_sharing').score, spendingExpected[x][y]);
            assert.equal(result.criteria.find(row => row.key === 'noise_frequency').score, [100, 50, 0][Math.abs(x - y)]);
            assert(result.percentage >= 0 && result.percentage <= 100);
        }
    }

    const perfect = structuredClone(a);
    for (const key of Object.keys(perfect.preferences)) perfect.preferences[key] = 'any';
    assert.equal(calculateCompatibility(perfect, perfect).percentage, 100);
});
