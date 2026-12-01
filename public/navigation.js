(() => {
    const header = document.querySelector('[data-site-navigation]');
    const path = location.pathname === '/index.html' ? '/' : location.pathname;
    const mainLinks = [
        ['/', 'Головна', 'home'],
        ['/roommates.html', 'Співмешканці', 'people', ['/roommate.html']],
        ['/housing.html', 'Житло', 'housing', ['/listing.html']],
        ['/favorites.html', 'Обране', 'heart'],
        ['/requests.html', 'Запити', 'requests'],
        ['/messages.html', 'Чати', 'chat']
    ];
    const guestLinks = [mainLinks[0], ['/register.html', 'Реєстрація', 'people'], ['/login.html', 'Вхід', 'exit']];
    const icons = {
        home: 'M3 11 12 3l9 8M5 10v10h14V10M9 20v-6h6v6',
        people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M14 3a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
        housing: 'M4 21V3h12v18m0-10h4v10M2 21h20M8 7h4m-4 4h4m-4 4h4m-3 6v-3h2v3',
        heart: 'M20.8 8.6c0 4.2-8.8 9.4-8.8 9.4S3.2 12.8 3.2 8.6A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 8.8 1.8Z',
        requests: 'M5 20h14V7h-4V4H9v3H5zM9 7h6M8 11h8m-8 4h8',
        chat: 'M21 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 15-4ZM9 11h1m3 0h1m3 0h1',
        profile: 'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
        arrow: 'm6 9 6 6 6-6',
        menu: 'M4 6h16M4 12h16M4 18h16',
        exit: 'M10 4H4v16h6m4-12 4 4-4 4m-6-4h10'
    };

    function icon(name) {
        const namespace = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(namespace, 'svg');
        const line = document.createElementNS(namespace, 'path');
        for (const [key, value] of Object.entries({
            viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none',
            stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'aria-hidden': 'true', focusable: 'false'
        })) svg.setAttribute(key, value);
        line.setAttribute('d', icons[name]);
        svg.append(line);
        return svg;
    }

    function control(tag, text, symbol) {
        const element = document.createElement(tag);
        element.className = 'site-nav-control';
        if (tag === 'button') element.type = 'button';
        if (symbol) element.append(icon(symbol));
        if (text) element.append(text);
        return element;
    }

    const mobile = control('button', 'Меню', 'menu');
    mobile.classList.add('site-nav-toggle');
    mobile.hidden = true;
    const nav = document.createElement('nav');
    nav.id = 'site-main-menu';
    nav.setAttribute('aria-label', 'Основна навігація');
    nav.hidden = true;

    const profile = document.createElement('div');
    profile.className = 'site-profile';
    profile.hidden = true;
    const profileButton = control('button', '', 'profile');
    profileButton.setAttribute('aria-label', 'Меню профілю');
    profileButton.append(icon('arrow'));
    const profileMenu = document.createElement('div');
    profileMenu.id = 'site-profile-menu';
    profileMenu.className = 'site-profile-menu';
    profileMenu.hidden = true;

    const error = document.createElement('p');
    error.className = 'error site-nav-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const retry = control('button', 'Повторити перевірку меню');
    retry.hidden = true;
    header.append(mobile, nav, profile, error, retry);
    profile.append(profileButton, profileMenu);

    function disclosure(button, panel, toggle) {
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-controls', panel.id);
        button.addEventListener('click', () => toggle(button.getAttribute('aria-expanded') !== 'true'));
    }

    function setMain(open) {
        mobile.setAttribute('aria-expanded', String(open));
        nav.classList.toggle('is-open', open);
        if (open) setProfile(false);
    }

    function setProfile(open) {
        profileButton.setAttribute('aria-expanded', String(open));
        profileMenu.hidden = !open;
        if (open) setMain(false);
    }

    disclosure(mobile, nav, setMain);
    disclosure(profileButton, profileMenu, setProfile);

    document.addEventListener('click', event => {
        if (!profile.contains(event.target)) setProfile(false);
        if (!nav.contains(event.target) && !mobile.contains(event.target)) setMain(false);
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (!profileMenu.hidden) {
            setProfile(false);
            profileButton.focus();
        } else if (mobile.getAttribute('aria-expanded') === 'true') {
            setMain(false);
            mobile.focus();
        } else return;
        event.preventDefault();
    });

    function updateProfileCurrent() {
        for (const link of profileMenu.querySelectorAll('a')) {
            const target = new URL(link.href);
            const blocked = path === '/account.html' && location.hash === '#blocked-users';
            if (target.pathname === path && (target.hash ? blocked : !blocked)) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
    }

    const badges = new Map();
    let countsTimer;
    let countsActive = false;
    let countsLoading = false;
    let countsDirty = false;

    function updateCountBadge(key, value) {
        const badge = badges.get(key);
        if (!badge) return;
        badge.hidden = value <= 0;
        badge.querySelector('[aria-hidden]').textContent = value > 99 ? '99+' : String(value);
        badge.querySelector('.sr-only').textContent = key === 'requests'
            ? 'Вхідних запитів в очікуванні: ' + value
            : 'Непрочитаних повідомлень: ' + value;
    }

    async function refreshNavigationCounts() {
        clearTimeout(countsTimer);
        if (!countsActive || document.hidden) return;
        if (countsLoading) {
            countsDirty = true;
            return;
        }
        countsLoading = true;
        countsDirty = false;
        const id = generation;
        try {
            const { requests, chats } = await apiRequest('/api/navigation-counts');
            if (id !== generation) return;
            updateCountBadge('requests', requests);
            updateCountBadge('chats', chats);
        } catch (error) {
            if (error.status === 401 && id === generation) render(false);
        } finally {
            countsLoading = false;
            if (countsActive && !document.hidden) {
                countsTimer = setTimeout(refreshNavigationCounts, countsDirty ? 0 : 30000);
            }
        }
    }

    function render(signedIn) {
        clearTimeout(countsTimer);
        countsActive = signedIn;
        badges.clear();
        nav.replaceChildren();
        profileMenu.replaceChildren();
        for (const [url, label, symbol, children] of signedIn ? mainLinks : guestLinks) {
            const link = control('a', label, symbol);
            link.href = url;
            if (path === url) link.setAttribute('aria-current', 'page');
            else if (children?.includes(path)) link.setAttribute('aria-current', 'location');
            if (signedIn && (symbol === 'requests' || symbol === 'chat')) {
                const badge = document.createElement('span');
                const visual = document.createElement('span');
                const accessible = document.createElement('span');
                badge.className = 'site-count-badge';
                badge.hidden = true;
                visual.setAttribute('aria-hidden', 'true');
                accessible.className = 'sr-only';
                badge.append(visual, accessible);
                link.append(badge);
                badges.set(symbol === 'chat' ? 'chats' : 'requests', badge);
            }
            nav.append(link);
        }

        if (signedIn) {
            for (const [url, label] of [
                ['/account.html', 'Мій профіль'],
                ['/my-listings.html', 'Мої оголошення'],
                ['/account.html#blocked-users', 'Заблоковані користувачі']
            ]) {
                const link = control('a', label);
                link.href = url;
                link.addEventListener('click', () => setProfile(false));
                profileMenu.append(link);
            }
            const logout = control('button', 'Вийти', 'exit');
            logout.id = 'logout';
            logout.addEventListener('click', async () => {
                logout.disabled = true;
                try {
                    await authRequest('logout', 'POST');
                    location.replace('/login.html');
                } catch (err) {
                    error.textContent = err.message;
                    error.hidden = false;
                    logout.disabled = false;
                }
            });
            profileMenu.append(logout);
            updateProfileCurrent();
        }

        nav.hidden = false;
        mobile.hidden = false;
        profile.hidden = !signedIn;
        if (signedIn) refreshNavigationCounts();
    }

    let generation = 0;
    function clearMenu() {
        clearTimeout(countsTimer);
        countsActive = false;
        nav.hidden = true;
        mobile.hidden = true;
        profile.hidden = true;
        error.hidden = true;
        retry.hidden = true;
        setMain(false);
        setProfile(false);
    }

    async function checkNavigationSession() {
        const id = ++generation;
        clearMenu();
        try {
            await authRequest('me');
            if (id === generation) render(true);
        } catch (err) {
            if (id !== generation) return;
            if (err.status === 401) render(false);
            else {
                error.textContent = err.message;
                error.hidden = false;
                retry.hidden = false;
            }
        }
    }

    window.addEventListener('navigation-counts-changed', refreshNavigationCounts);
    document.addEventListener('visibilitychange', refreshNavigationCounts);
    retry.addEventListener('click', checkNavigationSession);
    window.addEventListener('hashchange', updateProfileCurrent);
    window.addEventListener('pageshow', checkNavigationSession);
    window.addEventListener('pagehide', () => {
        ++generation;
        clearMenu();
    });
})();
