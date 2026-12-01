-- RoomieMatch — початкова схема PostgreSQL, версія 1.0.
-- Відповідає docs/requirements.md: 13 таблиць, 97 полів.
-- Виконувати один раз у порожній базі roomiematch.
-- Не створює саму базу даних, не видаляє і не перезаписує наявні дані.
-- Міжтабличні бізнес-правила описані наприкінці файла.

BEGIN;

-- 1. Облікові записи.
CREATE TABLE users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL CHECK (password_hash ~ '[^[:space:]]'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Сервер нормалізує email: trim + lowercase, перевіряє його формат.
    CONSTRAINT users_email_normalized CHECK (
        email = LOWER(email) AND email !~ '[[:space:]]' AND email <> ''
    )
);

-- 2. Профілі. NULL дозволено в незавершеній анкеті.
CREATE TABLE profiles (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    display_name VARCHAR(100) CHECK (display_name ~ '[^[:space:]]'),
    birth_date DATE,
    city VARCHAR(100) CHECK (city ~ '[^[:space:]]'),
    gender VARCHAR(20) NOT NULL DEFAULT 'not_specified'
        CHECK (gender IN ('female', 'male', 'not_specified')),
    preferred_roommate_gender VARCHAR(20) NOT NULL DEFAULT 'any'
        CHECK (preferred_roommate_gender IN ('female', 'male', 'any')),
    bio TEXT,
    photo_url TEXT CHECK (photo_url ~ '[^[:space:]]'),
    occupation_status VARCHAR(30)
        CHECK (occupation_status IN ('student', 'employed', 'student_employed', 'unemployed', 'other')),
    budget_min NUMERIC(10,2) CHECK (budget_min >= 0 AND budget_min <> 'NaN'::numeric),
    budget_max NUMERIC(10,2) CHECK (budget_max >= 0 AND budget_max <> 'NaN'::numeric),
    preferred_housing_type VARCHAR(20) NOT NULL DEFAULT 'any'
        CHECK (preferred_housing_type IN ('apartment', 'house', 'any')),
    preferred_room_type VARCHAR(20) NOT NULL DEFAULT 'any'
        CHECK (preferred_room_type IN ('private', 'shared', 'any')),
    CONSTRAINT profiles_budget_range CHECK (budget_min <= budget_max)
);

-- 3. Десять побутових звичок. NULL — ще не відповіли.
CREATE TABLE habits (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    smoking VARCHAR(20) CHECK (smoking IN ('none', 'outside', 'inside')),
    has_pets BOOLEAN,
    cleaning_frequency VARCHAR(20) CHECK (cleaning_frequency IN ('daily', 'several_weekly', 'weekly')),
    guest_frequency VARCHAR(20) CHECK (guest_frequency IN ('rarely', 'sometimes', 'often')),
    overnight_guests VARCHAR(20) CHECK (overnight_guests IN ('never', 'sometimes', 'often')),
    sleep_schedule VARCHAR(20) CHECK (sleep_schedule IN ('early', 'late', 'variable')),
    noise_frequency VARCHAR(20) CHECK (noise_frequency IN ('rarely', 'sometimes', 'often')),
    personal_space SMALLINT CHECK (personal_space BETWEEN 1 AND 5),
    sociability SMALLINT CHECK (sociability BETWEEN 1 AND 5),
    expense_sharing VARCHAR(30) CHECK (expense_sharing IN ('equal_split', 'per_purchase', 'separate'))
);

-- 4. Шість побажань і шість ознак обов'язковості.
-- NULL та any не можуть бути обов'язковими вимогами.
CREATE TABLE preferences (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    smoking_preference VARCHAR(20) CHECK (smoking_preference IN ('any', 'no_inside', 'non_smoker')),
    smoking_required BOOLEAN NOT NULL DEFAULT FALSE,
    pets_preference VARCHAR(20) CHECK (pets_preference IN ('any', 'no_pets', 'has_pets')),
    pets_required BOOLEAN NOT NULL DEFAULT FALSE,
    cleaning_preference VARCHAR(20) CHECK (cleaning_preference IN ('any', 'weekly', 'several_weekly', 'daily')),
    cleaning_required BOOLEAN NOT NULL DEFAULT FALSE,
    guests_preference VARCHAR(20) CHECK (guests_preference IN ('any', 'rarely', 'sometimes')),
    guests_required BOOLEAN NOT NULL DEFAULT FALSE,
    overnight_preference VARCHAR(20) CHECK (overnight_preference IN ('any', 'never', 'sometimes')),
    overnight_required BOOLEAN NOT NULL DEFAULT FALSE,
    sleep_preference VARCHAR(20) CHECK (sleep_preference IN ('any', 'early', 'late', 'variable')),
    sleep_required BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT preferences_smoking_required CHECK (
        NOT smoking_required OR (smoking_preference IS NOT NULL AND smoking_preference <> 'any')
    ),
    CONSTRAINT preferences_pets_required CHECK (
        NOT pets_required OR (pets_preference IS NOT NULL AND pets_preference <> 'any')
    ),
    CONSTRAINT preferences_cleaning_required CHECK (
        NOT cleaning_required OR (cleaning_preference IS NOT NULL AND cleaning_preference <> 'any')
    ),
    CONSTRAINT preferences_guests_required CHECK (
        NOT guests_required OR (guests_preference IS NOT NULL AND guests_preference <> 'any')
    ),
    CONSTRAINT preferences_overnight_required CHECK (
        NOT overnight_required OR (overnight_preference IS NOT NULL AND overnight_preference <> 'any')
    ),
    CONSTRAINT preferences_sleep_required CHECK (
        NOT sleep_required OR (sleep_preference IS NOT NULL AND sleep_preference <> 'any')
    )
);

-- 5. Оголошення. Ціна — за одне місце/людину на місяць у гривнях.
CREATE TABLE housing_listings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title VARCHAR(150) CHECK (title ~ '[^[:space:]]'),
    description TEXT CHECK (description ~ '[^[:space:]]'),
    city VARCHAR(100) CHECK (city ~ '[^[:space:]]'),
    district VARCHAR(100) CHECK (district ~ '[^[:space:]]'),
    housing_type VARCHAR(20) CHECK (housing_type IN ('apartment', 'house')),
    room_type VARCHAR(20) CHECK (room_type IN ('private', 'shared')),
    monthly_price NUMERIC(10,2) CHECK (monthly_price >= 0 AND monthly_price <> 'NaN'::numeric),
    total_rooms SMALLINT CHECK (total_rooms >= 1),
    available_places SMALLINT CHECK (available_places >= 1),
    available_from DATE,
    utilities_included BOOLEAN,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'active', 'paused', 'closed')),
    CONSTRAINT housing_listings_active_complete CHECK (
        status <> 'active' OR (
            title IS NOT NULL AND description IS NOT NULL
            AND city IS NOT NULL AND district IS NOT NULL
            AND housing_type IS NOT NULL AND room_type IS NOT NULL
            AND monthly_price IS NOT NULL AND total_rooms IS NOT NULL
            AND available_places IS NOT NULL AND available_from IS NOT NULL
            AND utilities_included IS NOT NULL
        )
    )
);

-- 6. Фотографії. Унікальні позиції 1–5 гарантують максимум 5 фото.
-- Мінімум одне фото активного оголошення контролюється сервером.
CREATE TABLE listing_photos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id BIGINT NOT NULL REFERENCES housing_listings(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL CHECK (image_url ~ '[^[:space:]]'),
    sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 1 AND 5),
    CONSTRAINT listing_photos_unique_order UNIQUE (listing_id, sort_order)
);

-- 7. Обране профілів.
CREATE TABLE favorite_profiles (
    user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    profile_user_id BIGINT REFERENCES profiles(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, profile_user_id),
    CONSTRAINT favorite_profiles_not_self CHECK (user_id <> profile_user_id)
);

-- 8. Обране оголошень.
CREATE TABLE favorite_listings (
    user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    listing_id BIGINT REFERENCES housing_listings(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, listing_id)
);

-- 9. Чати створюються раніше за запити через зовнішні ключі.
-- Ідентифікатори учасників впорядковуються: менший першим.
CREATE TABLE conversations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user1_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    user2_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT conversations_ordered_pair CHECK (user1_id < user2_id),
    CONSTRAINT conversations_unique_pair UNIQUE (user1_id, user2_id)
);

-- 10. Запити на співмешкання.
CREATE TABLE roommate_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    receiver_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    message TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
    conversation_id BIGINT REFERENCES conversations(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT roommate_requests_not_self CHECK (sender_id <> receiver_id),
    CONSTRAINT roommate_requests_conversation_status CHECK (
        (status = 'accepted') = (conversation_id IS NOT NULL)
    )
);

-- Заборонено два pending/accepted на ту саму пару навіть у зворотному напрямку.
CREATE UNIQUE INDEX uq_roommate_requests_active
    ON roommate_requests (LEAST(sender_id, receiver_id), GREATEST(sender_id, receiver_id))
    WHERE status IN ('pending', 'accepted');

-- 11. Запити на житло. Отримувач — автор оголошення.
CREATE TABLE housing_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    listing_id BIGINT NOT NULL REFERENCES housing_listings(id) ON DELETE RESTRICT,
    message TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
    conversation_id BIGINT REFERENCES conversations(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT housing_requests_conversation_status CHECK (
        (status = 'accepted') = (conversation_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_housing_requests_active
    ON housing_requests (sender_id, listing_id)
    WHERE status IN ('pending', 'accepted');

-- 12. Текстові повідомлення. Видалений запис зберігається без тексту.
CREATE TABLE messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
    sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    content TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ,
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT messages_content_state CHECK (
        (deleted_at IS NULL AND content IS NOT NULL
            AND content ~ '[^[:space:]]' AND CHAR_LENGTH(content) <= 2000)
        OR (deleted_at IS NOT NULL AND content IS NULL)
    )
);

-- 13. Особисте блокування. Напрямок важливий для розблокування.
CREATE TABLE blocked_users (
    blocker_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    blocked_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT blocked_users_not_self CHECK (blocker_id <> blocked_id)
);

-- Індекси основних пошуків, списків запитів і чатів.
-- PK та UNIQUE вже автоматично створюють власні індекси.
CREATE INDEX idx_profiles_city ON profiles (city);
CREATE INDEX idx_housing_listings_owner ON housing_listings (user_id);
CREATE INDEX idx_housing_listings_active_search
    ON housing_listings (city, district, monthly_price) WHERE status = 'active';
CREATE INDEX idx_favorite_profiles_target ON favorite_profiles (profile_user_id);
CREATE INDEX idx_favorite_listings_target ON favorite_listings (listing_id);
CREATE INDEX idx_roommate_requests_sender ON roommate_requests (sender_id, status);
CREATE INDEX idx_roommate_requests_receiver ON roommate_requests (receiver_id, status);
CREATE INDEX idx_roommate_requests_conversation ON roommate_requests (conversation_id);
CREATE INDEX idx_housing_requests_sender ON housing_requests (sender_id, status);
CREATE INDEX idx_housing_requests_listing ON housing_requests (listing_id, status);
CREATE INDEX idx_housing_requests_conversation ON housing_requests (conversation_id);
CREATE INDEX idx_conversations_user2 ON conversations (user2_id);
CREATE INDEX idx_messages_history ON messages (conversation_id, created_at, id);
CREATE INDEX idx_messages_unread ON messages (conversation_id, sender_id)
    WHERE read_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_blocked_users_target ON blocked_users (blocked_id);

COMMIT;

-- ============================================================
-- Серверна логіка (Express), НЕ реалізована цим SQL-файлом:
-- ============================================================
-- 1. Авторизація, хешування паролів, нормалізація та валідація email;
--    підтвердження 18+ при реєстрації, перевірка birth_date при
--    редагуванні профілю, завершеність анкет та алгоритм сумісності.
-- 2. Видимість профілів/оголошень, заборона власних оголошень в
--    обраному та запитах, незмінність автора, права власника.
-- 3. Активне оголошення має >= 1 фото. Сервер блокує рядок
--    оголошення в транзакції публікації/зміни фото, перевіряє
--    кількість фото і не дозволяє видалити останнє активне фото.
-- 4. Допустимі переходи статусів запитів та права на них;
--    при кожній зміні запиту встановлювати updated_at = NOW().
--    При прийнятті перевірити актуальність запиту, створити/знайти
--    один чат із правильними учасниками, оновити запит атомарно.
-- 5. При закритті/призупиненні житла скасувати pending-запити
--    на нього в тій самій транзакції, не змінюючи accepted.
-- 6. Перевіряти належність відправника до чату, права учасників,
--    редагування/видалення власних повідомлень і read_at.
-- 7. Особисте блокування: перевірити обидва напрямки; в одній
--    транзакції створити блок, скасувати взаємні pending-запити,
--    видалити взаємне обране. Чат лишається тільки для читання,
--    read_at не оновлюється. Зняти можна лише власний блок.
-- 8. Для конкурентних операцій потрібна узгоджена стратегія
--    блокувань рядків/пар і транзакцій; повторно перевіряти права
--    й умови після отримання блокування. Не покладатися лише на UI.
-- 9. Фізичне видалення облікових записів, чатів та опублікованих
--    оголошень не входить до обсягу. CASCADE прибирає залежні
--    анкети, обране, блокування та записи фото там, де видалення
--    дозволено; RESTRICT захищає історичні зв'язки. Видалення
--    файлів фото з диска виконується окремо, не зовнішнім ключем.