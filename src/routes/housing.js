const { Router, raw } = require('express');
const pool = require('../db.cjs');
const { requireAuth, requireLocalOrigin } = require('../middleware/auth');
const { listingValues, missingFields, searchFilters } = require('../utils/housing');
const { photoTypes, maxPhotoBytes, preparePhoto, createPhotoStorage } = require('../utils/profile-photo');

const storage = createPhotoStorage('listing-photos');
const types = Object.values(photoTypes);
const jsonPhotos = "jsonb_build_object('id', ph.id::text, 'sort_order', ph.sort_order, "
    + "'image_url', '/api/housing/' || l.id || '/photos/' || ph.id || '/' || ph.image_url)";
const fields = "l.id, (l.user_id = $1) AS is_owner, l.title, l.description, l.city, l.district, l.housing_type, l.room_type, "
    + "l.monthly_price, l.total_rooms, l.available_places, to_char(l.available_from, 'YYYY-MM-DD') AS available_from, "
    + "l.utilities_included, l.created_at, l.status, "
    + "COALESCE((SELECT jsonb_agg(" + jsonPhotos + " ORDER BY ph.sort_order) "
    + "FROM listing_photos ph WHERE ph.listing_id = l.id), '[]'::jsonb) AS photos";

const activeVisible = "l.status = 'active' "
    + 'AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = $1 AND b.blocked_id = l.user_id) '
    + 'AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = l.user_id AND b.blocked_id = $1)';
const listingVisible = '(l.user_id = $1 OR (' + activeVisible + '))';
const transitions = {
    draft: ['active', 'closed'], active: ['paused', 'closed'],
    paused: ['active', 'closed'], closed: []
};

class HousingError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function error404() {
    return new HousingError(404, 'Оголошення або фотографію не знайдено.');
}

function idValid(value) {
    return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

function readValues(req, parse) {
    if (!req.is('application/json')) throw new HousingError(415, 'Надішли дані у форматі JSON.');
    try {
        return parse(req.body);
    } catch (error) {
        throw new HousingError(400, error.message);
    }
}

async function loadListing(userId, id, visibility, includeOwner = false) {
    const { rows: [listing] } = await pool.query(
        'SELECT ' + fields + (includeOwner ? ', l.user_id AS owner_id' : '') + ' FROM housing_listings l WHERE l.id = $2 AND ' + visibility, [userId, id]
    );
    if (!listing) throw error404();
    return listing;
}

async function editOwned(req, edit) {
    const id = req.params.id;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: [listing] } = await client.query(
            'SELECT * FROM housing_listings WHERE id = $1 AND user_id = $2 FOR UPDATE',
            [id, req.session.userId]
        );
        if (!listing) throw error404();
        const result = await edit(client, listing);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function photosFor(client, id) {
    const { rows } = await client.query(
        'SELECT id, image_url, sort_order FROM listing_photos WHERE listing_id = $1 ORDER BY sort_order', [id]
    );
    return rows;
}

function createHousingRouter(port) {
    const router = Router();
    const checkOrigin = requireLocalOrigin(port);
    const owner = 'l.user_id = $1';

    router.use(requireAuth, (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    for (const parameter of ['id', 'photoId']) {
        router.param(parameter, (req, res, next, value) => next(idValid(value) ? undefined : error404()));
    }

    router.get('/', async (req, res) => {
        let filters;
        try {
            filters = searchFilters(req.query);
        } catch (error) {
            throw new HousingError(400, error.message);
        }
        const values = [req.session.userId, ...filters.map(([, value]) => value)];
        const where = filters.map(([sql], index) => ' AND ' + sql.replace('?', '$' + (index + 2))).join('');
        const { rows } = await pool.query('SELECT ' + fields + ' FROM housing_listings l WHERE '
            + activeVisible + where + ' ORDER BY l.created_at DESC, l.id DESC', values);
        res.json({ listings: rows });
    });

    router.post('/', checkOrigin, async (req, res) => {
        const entries = readValues(req, listingValues);
        const columns = ['user_id', ...entries.map(([field]) => field)];
        const values = [req.session.userId, ...entries.map(([, value]) => value)];
        const { rows: [row] } = await pool.query('INSERT INTO housing_listings (' + columns.join(', ') + ') VALUES ('
            + values.map((_, index) => '$' + (index + 1)).join(', ') + ') RETURNING id', values);
        res.status(201).json({ listing: await loadListing(req.session.userId, row.id, owner) });
    });

    router.get('/mine', async (req, res) => {
        const { rows } = await pool.query('SELECT ' + fields + ' FROM housing_listings l WHERE '
            + owner + ' ORDER BY l.created_at DESC, l.id DESC', [req.session.userId]);
        res.json({ listings: rows });
    });

    router.get('/mine/:id', async (req, res) => {
        res.json({ listing: await loadListing(req.session.userId, req.params.id, owner) });
    });

    router.put('/mine/:id', checkOrigin, async (req, res) => {
        const entries = readValues(req, listingValues);
        await editOwned(req, async (client, listing) => {
            const missing = missingFields({ ...listing, ...Object.fromEntries(entries) });
            if (listing.status === 'active' && missing.length) {
                throw new HousingError(400, 'Для активного оголошення заповни: ' + missing.join(', ') + '.');
            }
            if (!entries.length) return;
            const assignments = entries.map(([field], index) => field + ' = $' + (index + 2));
            await client.query('UPDATE housing_listings SET ' + assignments.join(', ') + ' WHERE id = $1',
                [listing.id, ...entries.map(([, value]) => value)]);
        });
        res.json({ listing: await loadListing(req.session.userId, req.params.id, owner) });
    });

    router.put('/mine/:id/status', checkOrigin, async (req, res) => {
        const status = readValues(req, body => {
            if (!body || Object.keys(body).length !== 1
                || typeof body.status !== 'string' || !Object.hasOwn(transitions, body.status)) {
                throw new Error('Вибери допустимий статус оголошення.');
            }
            return body.status;
        });

        await editOwned(req, async (client, listing) => {
            if (status === listing.status) return;
            if (!transitions[listing.status].includes(status)) throw new HousingError(409, 'Ця зміна статусу недоступна.');
            if (status === 'active') {
                const missing = missingFields(listing);
                if (missing.length) throw new HousingError(400, 'Для публікації заповни: ' + missing.join(', ') + '.');
                if (!(await photosFor(client, listing.id)).length) throw new HousingError(400, 'Додай щонайменше одну фотографію.');
            }
            await client.query('UPDATE housing_listings SET status = $2 WHERE id = $1', [listing.id, status]);
            if (listing.status === 'active') {
                await client.query(
                    "UPDATE housing_requests SET status = 'cancelled', updated_at = clock_timestamp() "
                    + "WHERE listing_id = $1 AND status = 'pending'", [listing.id]
                );
            }
        });
        res.json({ listing: await loadListing(req.session.userId, req.params.id, owner) });
    });

    const imageBody = [
        (req, res, next) => next(req.is(types) ? undefined : new HousingError(415, 'Вибери JPEG, PNG або WebP.')),
        raw({ type: types, limit: maxPhotoBytes, inflate: false })
    ];

    async function savePhoto(req, res) {
        const image = await preparePhoto(req.body, req.is(types));
        if (!image) throw new HousingError(415, 'Файл пошкоджений, завеликий за роздільністю або має недопустимий формат.');

        let newName;
        let oldName;
        try {
            await editOwned(req, async (client, listing) => {
                const photos = await photosFor(client, listing.id);
                const photoId = req.params.photoId;
                const old = photoId && photos.find(photo => photo.id === photoId);
                if (photoId && !old) throw error404();
                if (!old && photos.length >= 5) throw new HousingError(409, 'Можна додати до п’яти фотографій.');

                newName = await storage.store(image);
                if (old) {
                    await client.query('UPDATE listing_photos SET image_url = $2 WHERE id = $1', [old.id, newName]);
                    oldName = old.image_url;
                } else {
                    const slots = [1, 2, 3, 4, 5];
                    // Після видалення можуть залишитися прогалини. Додаємо в кінець, зберігаючи порядок.
                    const ids = photos.map(photo => photo.id);
                    if (photos.at(-1)?.sort_order === 5) await reorderPhotos(client, listing.id, photos, ids);
                    await client.query('INSERT INTO listing_photos (listing_id, image_url, sort_order) VALUES ($1, $2, $3)',
                        [listing.id, newName, photos.at(-1)?.sort_order === 5 ? ids.length + 1
                            : slots[(photos.at(-1)?.sort_order ?? 0)]]);
                }
            });
        } catch (error) {
            await storage.remove(newName);
            throw error;
        }
        await storage.remove(oldName);
        res.status(req.params.photoId ? 200 : 201).json({
            listing: await loadListing(req.session.userId, req.params.id, owner)
        });
    }

    router.post('/mine/:id/photos', checkOrigin, imageBody, savePhoto);

    router.put('/mine/:id/photos/order', checkOrigin, async (req, res) => {
        const ids = readValues(req, body => {
            if (!body || !Array.isArray(body.photo_ids) || body.photo_ids.length > 5
                || !body.photo_ids.every(idValid) || new Set(body.photo_ids).size !== body.photo_ids.length) {
                throw new Error('Передай повний порядок фотографій без повторів.');
            }
            return body.photo_ids;
        });
        await editOwned(req, async (client, listing) => {
            const photos = await photosFor(client, listing.id);
            if (ids.length !== photos.length || !photos.every(photo => ids.includes(photo.id))) {
                throw new HousingError(409, 'Список фото змінився. Онови сторінку і спробуй знову.');
            }
            await reorderPhotos(client, listing.id, photos, ids);
        });
        res.json({ listing: await loadListing(req.session.userId, req.params.id, owner) });
    });

    router.put('/mine/:id/photos/:photoId', checkOrigin, imageBody, savePhoto);

    router.delete('/mine/:id/photos/:photoId', checkOrigin, async (req, res) => {
        const name = await editOwned(req, async (client, listing) => {
            const photos = await photosFor(client, listing.id);
            const photo = photos.find(item => item.id === req.params.photoId);
            if (!photo) throw error404();
            if (listing.status === 'active' && photos.length === 1) {
                throw new HousingError(409, 'Заміни останнє фото або призупини оголошення перед видаленням.');
            }
            await client.query('DELETE FROM listing_photos WHERE id = $1', [photo.id]);
            return photo.image_url;
        });
        await storage.remove(name);
        res.status(204).end();
    });

    router.get('/:id/photos/:photoId/:name', async (req, res, next) => {
        const { rows: [photo] } = await pool.query(
            'SELECT ph.image_url FROM housing_listings l JOIN listing_photos ph ON ph.listing_id = l.id '
            + 'WHERE l.id = $2 AND ph.id = $3 AND ph.image_url = $4 AND ' + listingVisible,
            [req.session.userId, req.params.id, req.params.photoId, req.params.name]
        );
        if (!photo) throw error404();
        storage.send(photo.image_url, res, next);
    });

    router.get('/:id', async (req, res) => {
        res.json({ listing: await loadListing(req.session.userId, req.params.id, listingVisible, true) });
    });

    router.use((error, req, res, next) => {
        if (error instanceof HousingError) return res.status(error.status).json({ error: error.message });
        if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Фотографія має важити до 5 МБ.' });
        next(error);
    });

    return router;
}

async function reorderPhotos(client, listingId, photos, ids) {
    if (!ids.length) return;
    const names = new Map(photos.map(photo => [photo.id, photo.image_url]));
    // Зберігаємо id і файли, перевставляючи позиції в межах транзакції через звичайний UNIQUE.
    await client.query('DELETE FROM listing_photos WHERE listing_id = $1', [listingId]);
    await client.query(
        'INSERT INTO listing_photos (listing_id, id, image_url, sort_order) OVERRIDING SYSTEM VALUE '
        + 'SELECT $1, id, image_url, position FROM unnest($2::bigint[], $3::text[]) WITH ORDINALITY AS p(id, image_url, position)',
        [listingId, ids, ids.map(id => names.get(id))]
    );
}

async function visibleHousing(userId, ids, db = pool) {
    const { rows } = await db.query('SELECT ' + fields + ' FROM housing_listings l WHERE l.id = ANY($2::bigint[]) '
        + 'AND l.user_id <> $1 AND ' + activeVisible, [userId, ids]);
    return rows;
}

module.exports = createHousingRouter;
module.exports.visibleHousing = visibleHousing;
