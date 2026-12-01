const editor = document.querySelector('[data-profile-editor]');
const summary = document.querySelector('[data-profile-summary]');
const profileEndpoint = '/api/profile/me';
const photoEndpoint = profileEndpoint + '/photo';

const profileLabels = [["display_name","Ім’я",null],
    ["birth_date","Дата народження",null],
    ["city","Місто",null],
    ["gender","Стать",{"not_specified":"Не зазначено","female":"Жіноча","male":"Чоловіча"}],
    ["preferred_roommate_gender","Бажана стать співмешканця",{"any":"Без обмежень","female":"Жіноча","male":"Чоловіча"}],
    ["occupation_status","Зайнятість",{"":"Не зазначено","student":"Навчаюся","employed":"Працюю","student_employed":"Навчаюся і працюю","unemployed":"Не працюю","other":"Інше"}],
    ["budget_min","Мінімальний бюджет, грн/міс.",null],
    ["budget_max","Максимальний бюджет, грн/міс.",null],
    ["preferred_housing_type","Бажаний тип житла",{"any":"Без обмежень","apartment":"Квартира","house":"Будинок"}],
    ["preferred_room_type","Бажаний тип кімнати",{"any":"Без обмежень","private":"Окрема","shared":"Спільна"}],
    ["bio","Про себе",null]];
const budgetFormat = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });

function showProfilePhoto(image, url) {
    image.hidden = !url;
    if (url) image.src = url;
    else image.removeAttribute('src');
}

if (summary) {
    document.querySelector('[data-account]').addEventListener('account-ready', async () => {
        const values = summary.querySelector('dl');
        const photo = summary.querySelector('img');
        const message = summary.querySelector('#profile-summary-status');
        const readiness = summary.querySelector('#completion-status');
        const stages = summary.querySelectorAll('[data-completion]');
        readiness.textContent = '';
        for (const stage of stages) stage.textContent = '';
        values.replaceChildren();
        showProfilePhoto(photo, null);
        summary.hidden = false;
        message.textContent = 'Завантажуємо профіль…';

        try {
            const { profile, completion } = await apiRequest(profileEndpoint);
            for (const stage of stages) {
                stage.textContent = completion[stage.dataset.completion] ? '· Заповнено' : '· Потрібно заповнити';
            }
            readiness.textContent = completion.ready
                ? 'Усі три етапи заповнено.'
                : 'Для готовності до пошуку заповни всі три етапи.';
            if (!profile) {
                message.textContent = 'Профіль ще не створено. Почни з імені або міста.';
                return;
            }

            showProfilePhoto(photo, profile.photo_url);
            for (const [field, label, labels] of profileLabels) {
                const key = document.createElement('dt');
                const description = document.createElement('dd');
                key.textContent = label;
                let value = profile[field];

                if (field === 'birth_date' && value) {
                    value = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeZone: 'UTC' })
                        .format(new Date(value + 'T00:00:00Z')) + ' · ' + profile.age + ' р.';
                }
                if (field.startsWith('budget_') && value !== null) value = budgetFormat.format(value);
                description.textContent = labels?.[value ?? ''] ?? value ?? 'Не зазначено';
                values.append(key, description);
            }
            message.textContent = '';
        } catch (error) {
            if (error.status === 401) location.replace('/login.html');
            else message.textContent = error.message;
        }
    });
}

if (editor) {
    const form = editor.querySelector('#profile-form');
    const content = editor.querySelector('#profile-content');
    const loading = editor.querySelector('#profile-load');
    const loadError = editor.querySelector('#profile-error');
    const retry = editor.querySelector('#profile-retry');
    const saveError = editor.querySelector('#profile-save-error');
    const save = form.querySelector('[type="submit"]');
    const photoForm = editor.querySelector('#photo-form');
    const fileInput = photoForm.querySelector('#photo-file');
    const upload = photoForm.querySelector('[type="submit"]');
    const remove = editor.querySelector('#delete-photo');
    const photoStatus = editor.querySelector('#photo-status');
    const photoError = editor.querySelector('#photo-error');
    const photo = editor.querySelector('#profile-photo');
    const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

    function showError(area, error) {
        if (error.status === 401) location.replace('/login.html');
        else area.textContent = error.message;
    }

    function updatePhoto(url) {
        showProfilePhoto(photo, url);
        remove.hidden = !url;
    }

    async function loadProfile() {
        loading.textContent = 'Завантажуємо профіль…';
        loadError.textContent = '';
        content.hidden = true;
        retry.hidden = true;
        try {
            const { profile } = await apiRequest(profileEndpoint);
            form.reset();
            if (profile) {
                for (const [field] of profileLabels) form.elements[field].value = profile[field] ?? '';
            }
            updatePhoto(profile?.photo_url);
            content.hidden = false;
        } catch (error) {
            showError(loadError, error);
            retry.hidden = false;
        } finally {
            loading.textContent = '';
        }
    }

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (save.disabled || upload.disabled) return;

        const data = Object.fromEntries([...new FormData(form)].map(([field, value]) => [field, value || null]));
        save.disabled = true;
        save.textContent = 'Зберігаємо…';
        saveError.textContent = '';
        try {
            await apiRequest(profileEndpoint, 'PUT', data);
            location.assign('/account.html');
        } catch (error) {
            showError(saveError, error);
        } finally {
            save.disabled = false;
            save.textContent = 'Зберегти профіль';
        }
    });

    async function changePhoto(file) {
        if (upload.disabled || save.disabled) return;
        photoError.textContent = '';
        photoStatus.textContent = '';

        if (file && (!photoTypes.includes(file.type) || file.size > 5 * 1024 * 1024)) {
            photoError.textContent = 'Вибери файл JPEG, PNG або WebP розміром до 5 МБ.';
            return;
        }

        upload.disabled = true;
        remove.disabled = true;
        save.disabled = true;
        fileInput.disabled = true;
        photoStatus.textContent = file ? 'Завантажуємо фото…' : 'Видаляємо фото…';
        try {
            const result = await apiRequest(photoEndpoint, file ? 'PUT' : 'DELETE', file);
            updatePhoto(result?.photo_url);
            photoForm.reset();
            photoStatus.textContent = file ? 'Фото збережено.' : 'Фото видалено.';
        } catch (error) {
            photoStatus.textContent = '';
            showError(photoError, error);
        } finally {
            upload.disabled = false;
            remove.disabled = false;
            save.disabled = false;
            fileInput.disabled = false;
        }
    }

    photoForm.addEventListener('submit', event => {
        event.preventDefault();
        if (fileInput.files[0]) changePhoto(fileInput.files[0]);
    });
    remove.addEventListener('click', () => changePhoto());
    retry.addEventListener('click', loadProfile);
    window.addEventListener('pageshow', loadProfile);
}
