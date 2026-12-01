const form = document.querySelector('[data-auth]');
const account = document.querySelector('[data-account]');

async function apiRequest(url, method = 'GET', data) {
    const options = { method, credentials: 'same-origin' };
    if (data instanceof Blob) {
        options.headers = { 'Content-Type': data.type };
        options.body = data;
    } else if (data !== undefined) {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(data);
    }

    let response;
    try {
        response = await fetch(url, options);
    } catch {
        throw new Error('Не вдалося з’єднатися із сервером. Перевір підключення та спробуй ще раз.');
    }

    if (response.status === 204) return null;

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
        const error = new Error(payload?.error || 'Сервер не зміг обробити запит. Спробуй ще раз.');
        error.status = response.status;
        throw error;
    }

    return payload;
}

async function authRequest(action, method = 'GET', data) {
    const payload = await apiRequest('/api/auth/' + action, method, data);
    return payload?.user;
}

function showFieldError(field, message, errorArea) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', errorArea.id);
    errorArea.textContent = message;
    field.focus();
}

if (form) {
    const action = form.dataset.auth;
    const errorArea = document.querySelector('#form-error');
    const submitButton = form.querySelector('[type="submit"]');
    const submitLabel = submitButton.textContent;
    const { email, password, confirmation, ageConfirmed } = form.elements;

    function clearError() {
        errorArea.textContent = '';
        form.querySelectorAll('[aria-invalid]').forEach((field) => {
            field.removeAttribute('aria-invalid');
            field.removeAttribute('aria-errormessage');
        });
    }

    form.addEventListener('input', clearError);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submitButton.disabled) return;
        clearError();

        const normalizedEmail = email.value.trim().toLowerCase();
        if (normalizedEmail.length > 255 || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(normalizedEmail)) {
            return showFieldError(email, 'Вкажи коректну електронну адресу.', errorArea);
        }

        const length = Array.from(password.value).length;
        if (length < 12 || length > 128) {
            return showFieldError(password, 'Пароль має містити від 12 до 128 символів.', errorArea);
        }

        const data = { email: normalizedEmail, password: password.value };
        if (action === 'register') {
            if (confirmation.value !== password.value) {
                return showFieldError(confirmation, 'Паролі мають збігатися.', errorArea);
            }
            if (!ageConfirmed.checked) {
                return showFieldError(ageConfirmed, 'Підтвердь, що тобі виповнилося 18 років.', errorArea);
            }
            data.ageConfirmed = true;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Зачекай…';
        try {
            await authRequest(action, 'POST', data);
            form.reset();
            location.replace('/account.html');
        } catch (error) {
            errorArea.textContent = error.message;
            submitButton.disabled = false;
            submitButton.textContent = submitLabel;
            submitButton.focus();
        }
    });

    for (const toggle of form.querySelectorAll('[data-password-toggle]')) {
        const field = document.getElementById(toggle.dataset.passwordToggle);
        const fieldLabel = field === confirmation ? 'підтвердження пароля' : 'пароль';
        toggle.addEventListener('click', () => {
            const show = field.type === 'password';
            field.type = show ? 'text' : 'password';
            toggle.textContent = show ? 'Приховати' : 'Показати';
            toggle.setAttribute('aria-label', toggle.textContent + ' ' + fieldLabel);
        });
    }
}

if (account) {
    const details = document.querySelector('#account-details');
    const email = document.querySelector('#account-email');
    const status = document.querySelector('#account-status');
    const errorArea = document.querySelector('#account-error');
    const logout = document.querySelector('#logout');
    const retry = document.querySelector('#retry');

    async function checkSession() {
        account.querySelector('[data-profile-summary]').hidden = true;
        details.hidden = true;
        email.textContent = '';
        logout.hidden = true;
        retry.hidden = true;
        errorArea.textContent = '';
        status.textContent = 'Перевіряємо сесію…';

        try {
            const user = await authRequest('me');
            email.textContent = user.email;
            details.hidden = false;
            logout.hidden = false;
            account.dispatchEvent(new Event('account-ready'));
        } catch (error) {
            if (error.status === 401) {
                location.replace('/login.html');
                return;
            }
            errorArea.textContent = error.message;
            retry.hidden = false;
        } finally {
            status.textContent = '';
        }
    }

    retry.addEventListener('click', checkSession);
    logout.addEventListener('click', async () => {
        logout.disabled = true;
        logout.textContent = 'Виходимо…';
        errorArea.textContent = '';

        try {
            await authRequest('logout', 'POST');
            account.querySelector('[data-profile-summary]').hidden = true;
            details.hidden = true;
            email.textContent = '';
            location.replace('/login.html');
        } catch (error) {
            errorArea.textContent = error.message;
            logout.disabled = false;
            logout.textContent = 'Вийти';
            logout.focus();
        }
    });

    window.addEventListener('pageshow', checkSession);
}
