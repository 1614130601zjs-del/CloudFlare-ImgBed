import { getDatabase } from '../utils/databaseAdapter.js';
import { userAuthCheck, UnauthorizedResponse } from '../utils/auth/userAuth.js';

const KEY_PREFIX = 'manage@view-once@';
const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, authCode',
    },
});
const readShare = async (db, id) => {
    const raw = await db.getSetting(KEY_PREFIX + id);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { return null; }
};

export async function onRequestOptions() {
    return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, authCode',
    }});
}

export async function onRequestGet(context) {
    const id = new URL(context.request.url).searchParams.get('id') || '';
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return json({ error: '分享链接无效' }, 400);
    const share = await readShare(getDatabase(context.env), id);
    if (!share || share.expiresAt < Date.now()) return json({ error: '分享已失效' }, 404);
    return json({ ok: true, max: share.max, unlimited: share.max === null, used: share.max === null ? 0 : share.viewers.length, mode: share.mode, blur: ['light','medium','heavy','solid'].includes(share.blur) ? share.blur : 'heavy', title: typeof share.title === 'string' ? share.title : '', coverUrl: typeof share.coverUrl === 'string' ? share.coverUrl : '', coverBlur: ['light','medium','heavy','solid'].includes(share.coverBlur) ? share.coverBlur : 'heavy' });
}

export async function onRequestPost(context) {
    const { request, env } = context;
    let body;
    try { body = await request.json(); } catch (_) { return json({ error: '请求内容无效' }, 400); }

    if (body.action === 'create') {
        const url = new URL(request.url);
        if (!await userAuthCheck(env, url, request, 'upload')) return UnauthorizedResponse('Unauthorized');
        let imageUrl;
        try {
            imageUrl = new URL(String(body.url || ''));
            if (!['http:', 'https:'].includes(imageUrl.protocol)) throw new Error();
        } catch (_) { return json({ error: '图片链接无效' }, 400); }
        const unlimited = body.max === 'unlimited' || body.max === 0 || body.max === '0';
        const max = unlimited ? null : (body.max == null || body.max === '' ? 1 : Number(body.max));
        const mode = body.mode === 'hold' ? 'hold' : 'timer';
        const blur = ['light', 'medium', 'heavy', 'solid'].includes(body.blur) ? body.blur : 'heavy';
        const title = String(body.title || '').trim().slice(0, 60);
        let coverUrl = '';
        try {
            if (body.coverUrl) {
                const parsedCover = new URL(String(body.coverUrl));
                if (!['http:', 'https:'].includes(parsedCover.protocol)) throw new Error();
                coverUrl = parsedCover.href;
            }
        } catch (_) { return json({ error: '伪装封面链接无效' }, 400); }
        const coverBlur = ['light', 'medium', 'heavy', 'solid'].includes(body.coverBlur) ? body.coverBlur : 'heavy';
        if (!unlimited && ![1, 3, 5, 10].includes(max)) return json({ error: '查看次数选项无效' }, 400);
        const id = crypto.randomUUID().replace(/-/g, '');
        const share = {
            url: imageUrl.href,
            max,
            mode,
            blur,
            title,
            coverUrl,
            coverBlur,
            viewers: [],
            createdAt: Date.now(),
            expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
        };
        await getDatabase(env).putSetting(KEY_PREFIX + id, JSON.stringify(share));
        return json({ ok: true, id, max: share.max, unlimited: share.max === null, mode: share.mode, blur: share.blur, expiresAt: share.expiresAt });
    }

    if (body.action === 'reveal') {
        const id = String(body.id || '');
        const viewerId = String(body.viewerId || '');
        if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id) || !/^[a-zA-Z0-9_-]{16,100}$/.test(viewerId)) {
            return json({ error: '请求参数无效' }, 400);
        }
        const db = getDatabase(env);
        const share = await readShare(db, id);
        if (!share || share.expiresAt < Date.now()) return json({ error: '分享已失效' }, 404);
        if (share.max !== null) {
            if (share.viewers.includes(viewerId)) return json({ error: '这个浏览器已经查看过了' }, 410);
            if (share.viewers.length >= share.max) return json({ error: '这张图片的查看名额已用完' }, 410);
            share.viewers.push(viewerId);
            share.lastViewedAt = Date.now();
            await db.putSetting(KEY_PREFIX + id, JSON.stringify(share));
        }
        return json({ ok: true, url: share.url, mode: share.mode, blur: ['light','medium','heavy','solid'].includes(share.blur) ? share.blur : 'heavy', coverUrl: typeof share.coverUrl === 'string' ? share.coverUrl : '', coverBlur: ['light','medium','heavy','solid'].includes(share.coverBlur) ? share.coverBlur : 'heavy', title: typeof share.title === 'string' ? share.title : '', unlimited: share.max === null, remaining: share.max === null ? null : share.max - share.viewers.length });
    }

    return json({ error: '不支持的操作' }, 400);
}
