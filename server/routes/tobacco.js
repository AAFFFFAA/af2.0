'use strict';

const express = require('express');
const db = require('../db');
const auth = require('../auth');

const router = express.Router();

/**
 * Поиск табаков по подстроке в названии (русские буквы).
 * Возвращает до 30 вариантов, отсортированных так,
 * чтобы более точные совпадения (с начала названия) шли первыми.
 */
router.get('/search', auth.requireMaster, (req, res) => {
  const qRaw = String(req.query.q || '').trim().toLowerCase();
  const brand = String(req.query.brand || '').trim();

  if (qRaw.length < 1) {
    // По пустому запросу — отдадим топ-30 по бренду или вообще
    const rows = brand
      ? db.prepare(`SELECT id, brand, name FROM tobaccos WHERE brand = ? ORDER BY name LIMIT 30`).all(brand)
      : db.prepare(`SELECT id, brand, name FROM tobaccos ORDER BY brand, name LIMIT 30`).all();
    return res.json(rows);
  }

  const like = `%${qRaw}%`;
  const startsLike = `${qRaw}%`;
  const rows = brand
    ? db.prepare(`
        SELECT id, brand, name FROM tobaccos
        WHERE brand = ? AND name_lc LIKE ?
        ORDER BY (CASE WHEN name_lc LIKE ? THEN 0 ELSE 1 END), name
        LIMIT 30
      `).all(brand, like, startsLike)
    : db.prepare(`
        SELECT id, brand, name FROM tobaccos
        WHERE name_lc LIKE ?
        ORDER BY (CASE WHEN name_lc LIKE ? THEN 0 ELSE 1 END), brand, name
        LIMIT 30
      `).all(like, startsLike);

  res.json(rows);
});

/**
 * Список брендов.
 */
router.get('/brands', auth.requireMaster, (req, res) => {
  const rows = db.prepare(`SELECT DISTINCT brand FROM tobaccos ORDER BY brand`).all();
  const all = rows.map(r => r.brand);
  let featured = [];
  try {
    const raw = db.prepare(`SELECT value FROM settings WHERE key = 'featured_brands'`).get();
    if (raw && raw.value) featured = JSON.parse(raw.value).filter(b => all.includes(b));
  } catch {}
  // Если админ не задал избранные — берём первые 5 брендов по алфавиту
  if (!featured.length) featured = all.slice(0, 5);
  let highlight = null;
  try {
    const raw = db.prepare(`SELECT value FROM settings WHERE key = 'highlight_brand'`).get();
    if (raw && raw.value && all.includes(raw.value)) highlight = raw.value;
  } catch {}
  res.json({ all, featured, highlight });
});

module.exports = router;
