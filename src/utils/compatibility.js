const directional = [
    ['smoking', 'Куріння', 15, 'smoking', ['none', 'outside', 'inside'], {
        no_inside: [100, 100, 0], non_smoker: [100, 50, 0]
    }],
    ['pets', 'Домашні тварини', 10, 'has_pets', [false, true], {
        no_pets: [100, 50], has_pets: [50, 100]
    }],
    ['cleaning', 'Прибирання', 15, 'cleaning_frequency', ['daily', 'several_weekly', 'weekly'], {
        weekly: [100, 100, 100], several_weekly: [100, 100, 50], daily: [100, 50, 0]
    }],
    ['guests', 'Гості', 10, 'guest_frequency', ['rarely', 'sometimes', 'often'], {
        rarely: [100, 50, 0], sometimes: [100, 100, 50]
    }],
    ['overnight', 'Гості з ночівлею', 10, 'overnight_guests', ['never', 'sometimes', 'often'], {
        never: [100, 50, 0], sometimes: [100, 100, 50]
    }],
    ['sleep', 'Режим сну', 10, 'sleep_schedule', ['early', 'late', 'variable'], {
        early: [100, 50, 75], late: [50, 100, 75], variable: [75, 75, 100]
    }]
];

const noise = ['rarely', 'sometimes', 'often'];
const spending = ['equal_split', 'per_purchase', 'separate'];
const spendingScores = [[100, 75, 0], [75, 100, 75], [0, 75, 100]];
const direct = [
    ['noise_frequency', 'Рівень шуму', 10, (a, b) => 100 - 50 * Math.abs(noise.indexOf(a) - noise.indexOf(b))],
    ['personal_space', 'Особистий простір', 10, (a, b) => 100 - 25 * Math.abs(a - b)],
    ['sociability', 'Комунікабельність', 5, (a, b) => 100 - 25 * Math.abs(a - b)],
    ['expense_sharing', 'Побутові витрати', 5, (a, b) => spendingScores[spending.indexOf(a)][spending.indexOf(b)]]
];

function directionalScore(key, preference, habit) {
    if (preference === 'any') return 100;
    const [, , , , habits, matrix] = directional.find(criterion => criterion[0] === key);
    return matrix[preference][habits.indexOf(habit)];
}

function calculateCompatibility(a, b) {
    const criteria = [];
    for (const [key, label, weight, habit] of directional) {
        const aToB = directionalScore(key, a.preferences[key + '_preference'], b.habits[habit]);
        const bToA = directionalScore(key, b.preferences[key + '_preference'], a.habits[habit]);
        if ((a.preferences[key + '_required'] && aToB !== 100)
            || (b.preferences[key + '_required'] && bToA !== 100)) return null;
        criteria.push({ key, label, weight, score: (aToB + bToA) / 2 });
    }
    for (const [key, label, weight, compare] of direct) {
        criteria.push({ key, label, weight, score: compare(a.habits[key], b.habits[key]) });
    }

    const percentage = criteria.reduce((sum, { weight, score }) => sum + weight * score, 0) / 100;
    const matches = criteria.filter(({ score }) => score > 0)
        .sort((left, right) => right.score - left.score).slice(0, 3).map(({ label }) => label);
    const differences = criteria.filter(({ score }) => score < 100)
        .sort((left, right) => left.score - right.score).slice(0, 3).map(({ label }) => label);
    return {
        percentage,
        criteria,
        explanation: {
            matches: matches.length ? 'Найбільші збіги: ' + matches.join(', ') + '.' : 'Збігів за окремими критеріями немає.',
            differences: differences.length ? 'Найбільші відмінності: ' + differences.join(', ') + '.' : 'За всіма критеріями оцінка 100%.'
        }
    };
}

module.exports = { directionalScore, calculateCompatibility };
