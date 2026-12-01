const questionnaire = document.querySelector('[data-questionnaire]');
const questionnaireType = questionnaire.dataset.questionnaire;
const questionnaireUrl = '/api/' + questionnaireType + '/me';
const questionnaireForm = questionnaire.querySelector('form');
const questionnaireStatus = questionnaire.querySelector('#questionnaire-status');
const questionnaireLoadError = questionnaire.querySelector('#questionnaire-load-error');
const questionnaireSaveError = questionnaire.querySelector('#questionnaire-save-error');
const questionnaireRetry = questionnaire.querySelector('#questionnaire-retry');
const questionnaireSave = questionnaireForm.querySelector('[type="submit"]');
const fields = [...questionnaireForm.querySelectorAll('select, input[type="checkbox"]')];
const flags = fields.filter(field => field.type === 'checkbox');
let savedAnswers = {};

function readAnswer(field) {
    if (field.type === 'checkbox') return field.checked;
    if (field.value === '') return null;
    if (field.dataset.type === 'number') return Number(field.value);
    if (field.dataset.type === 'boolean') return field.value === 'true';
    return field.value;
}

function syncRequiredFlags() {
    for (const flag of flags) {
        const answer = questionnaireForm.elements[flag.dataset.answer].value;
        flag.disabled = answer === '' || answer === 'any';
        if (flag.disabled) flag.checked = false;
    }
}

function questionnaireError(area, error) {
    if (error.status === 401) location.replace('/login.html');
    else area.textContent = error.message;
}

async function loadQuestionnaire() {
    questionnaireStatus.textContent = 'Завантажуємо відповіді…';
    questionnaireLoadError.textContent = '';
    questionnaireSaveError.textContent = '';
    questionnaireForm.hidden = true;
    questionnaireRetry.hidden = true;

    try {
        const payload = await apiRequest(questionnaireUrl);
        const answers = payload[questionnaireType];
        for (const field of fields) {
            const value = answers?.[field.name];
            if (field.type === 'checkbox') field.checked = value === true;
            else field.value = value ?? '';
        }
        syncRequiredFlags();
        savedAnswers = Object.fromEntries(fields.map(field => [field.name, readAnswer(field)]));
        questionnaireForm.hidden = false;
    } catch (error) {
        questionnaireError(questionnaireLoadError, error);
        if (error.status !== 401) questionnaireRetry.hidden = false;
    } finally {
        questionnaireStatus.textContent = '';
    }
}

questionnaireForm.addEventListener('change', syncRequiredFlags);
questionnaireForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (questionnaireSave.disabled) return;

    const answers = Object.fromEntries(fields.map(field => [field.name, readAnswer(field)]));
    const changes = Object.fromEntries(Object.entries(answers).filter(([key, value]) => savedAnswers[key] !== value));

    questionnaireSave.disabled = true;
    questionnaireSave.textContent = 'Зберігаємо…';
    questionnaireSaveError.textContent = '';
    try {
        await apiRequest(questionnaireUrl, 'PUT', changes);
        location.assign('/account.html');
    } catch (error) {
        questionnaireError(questionnaireSaveError, error);
    } finally {
        questionnaireSave.disabled = false;
        questionnaireSave.textContent = 'Зберегти відповіді';
    }
});

questionnaireRetry.addEventListener('click', loadQuestionnaire);
window.addEventListener('pageshow', loadQuestionnaire);
