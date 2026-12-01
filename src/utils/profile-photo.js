const { mkdir, writeFile, unlink } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const sharp = require('sharp');

const urlPrefix = '/api/profile/me/photo/';
const photoTypes = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const photoName = /^[0-9a-f-]{36}\.webp$/;
const maxPhotoBytes = 5 * 1024 * 1024;

async function preparePhoto(buffer, contentType) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) return null;

    try {
        const image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' });
        const { format } = await image.metadata();
        if (!Object.hasOwn(photoTypes, format) || photoTypes[format] !== contentType) return null;

        return await image.rotate()
            .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 85 })
            .toBuffer();
    } catch {
        return null;
    }
}

function createPhotoStorage(directory) {
    const root = path.resolve(__dirname, '..', '..', 'uploads', directory);

    async function store(buffer) {
        await mkdir(root, { recursive: true });
        const name = randomUUID() + '.webp';
        await writeFile(path.join(root, name), buffer, { flag: 'wx' });
        return name;
    }

    async function remove(name) {
        if (typeof name !== 'string' || !photoName.test(name)) return;
        try {
            await unlink(path.join(root, name));
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('Помилка видалення фото:', error.code);
        }
    }

    function send(name, res, next) {
        const notFound = () => res.status(404).json({ error: 'Фото не знайдено.' });
        if (!photoName.test(name)) return notFound();
        res.set('X-Content-Type-Options', 'nosniff');
        res.sendFile(name, { root }, error => {
            if (!error) return;
            if (error.status === 404 && !res.headersSent) return notFound();
            next(error);
        });
    }

    return { store, remove, send, root };
}

const profileStorage = createPhotoStorage('profile-photos');

async function storePhoto(buffer) {
    return urlPrefix + await profileStorage.store(buffer);
}

async function removePhoto(url) {
    if (url?.startsWith(urlPrefix)) await profileStorage.remove(url.slice(urlPrefix.length));
}

module.exports = {
    createPhotoStorage, sendProfilePhoto: profileStorage.send, photoDirectory: profileStorage.root,
    urlPrefix, photoTypes, photoName, maxPhotoBytes, preparePhoto, storePhoto, removePhoto
};
