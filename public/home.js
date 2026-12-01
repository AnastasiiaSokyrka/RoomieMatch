const guestPanel = document.querySelector('#home-guest');
const memberPanel = document.querySelector('#home-member');
const sessionPanel = document.querySelector('.home-session');
const homeStatus = document.querySelector('#home-status');
const homeError = document.querySelector('#home-error');
const retrySession = document.querySelector('#home-retry');
const greeting = document.querySelector('#home-greeting');
let checkId = 0;

function showSessionCheck() {
    guestPanel.hidden = true;
    memberPanel.hidden = true;
    sessionPanel.hidden = false;
    retrySession.hidden = true;
    homeError.textContent = '';
    homeStatus.textContent = 'Перевіряємо сесію…';
}

async function loadHome() {
    const id = ++checkId;
    showSessionCheck();
    let signedIn = false;

    try {
        await authRequest('me');
        signedIn = true;
        const { profile } = await apiRequest('/api/profile/me');
        if (id !== checkId) return;

        const name = profile?.display_name?.trim();
        greeting.textContent = name ? 'Вітаємо, ' + name + '!' : 'Вітаємо в RoomieMatch!';
        sessionPanel.hidden = true;
        memberPanel.hidden = false;
    } catch (error) {
        if (id !== checkId) return;
        if (error.status === 401) {
            sessionPanel.hidden = true;
            guestPanel.hidden = false;
            return;
        }

        homeStatus.textContent = '';
        homeError.textContent = signedIn ? 'Не вдалося завантажити ім’я. ' + error.message : error.message;
        retrySession.hidden = false;
        if (signedIn) {
            greeting.textContent = 'Вітаємо в RoomieMatch!';
            memberPanel.hidden = false;
        }
    }
}

retrySession.addEventListener('click', loadHome);
window.addEventListener('pageshow', loadHome);
window.addEventListener('pagehide', () => {
    ++checkId;
    showSessionCheck();
});
