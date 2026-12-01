const { mkdir, writeFile, unlink } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const sharp = require('sharp');

const photoDirectory = path.resolve(__dirname, '..', '..', 'uploads', 'profile-photos');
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

async function storePhoto(buffer) {
    await mkdir(photoDirectory, { recursive: true });
    const name = randomUUID() + '.webp';
    await writeFile(path.join(photoDirectory, name), buffer, { flag: 'wx' });
    return urlPrefix + name;
}

async function removePhoto(url) {
    if (!url?.startsWith(urlPrefix)) return;
    const name = url.slice(urlPrefix.length);
    if (!photoName.test(name)) return;

    try {
        await unlink(path.join(photoDirectory, name));
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Помилка видалення фото:', error.code);
    }
}

function sendProfilePhoto(name, res, next) {
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(name, { root: photoDirectory }, error => {
        if (!error) return;
        if (error.status === 404 && !res.headersSent) {
            return res.status(404).json({ error: 'Фото не знайдено.' });
        }
        next(error);
    });
}

module.exports = { sendProfilePhoto, photoDirectory, urlPrefix, photoTypes, photoName, maxPhotoBytes, preparePhoto, storePhoto, removePhoto };
