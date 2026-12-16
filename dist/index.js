// src/index.ts
import crypto from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";

// src/db.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "libsql";
var here = path.dirname(fileURLToPath(import.meta.url));
var tursoUrl = process.env.TURSO_DATABASE_URL?.trim() || process.env.LIBSQL_URL?.trim();
var tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim() || process.env.LIBSQL_AUTH_TOKEN?.trim() || "";
var defaultDbPath = process.env.DATABASE_PATH ? path.resolve(process.env.DATABASE_PATH) : tursoUrl ? path.resolve(os.tmpdir(), "zhilvyuntu", "zhilvyuntu.sqlite") : path.resolve(here, "../data/zhilvyuntu.sqlite");
var SCHEMA = `
CREATE TABLE IF NOT EXISTS cities (
  id TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS city_contents (
  city_id TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guides (
  id TEXT PRIMARY KEY,
  city_id TEXT,
  status TEXT NOT NULL DEFAULT '\u5DF2\u53D1\u5E03',
  source TEXT NOT NULL DEFAULT 'seed',
  author_id TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spot_pages (
  id TEXT PRIMARY KEY,
  city_id TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spot_fallbacks (
  spot_id TEXT PRIMARY KEY,
  path TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guide_comments (
  id TEXT PRIMARY KEY,
  guide_id TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS search_index (
  id TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hot_searches (
  term TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_states (
  user_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  city_id TEXT,
  stage TEXT,
  data TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spot_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  trip_id TEXT,
  spot_id TEXT,
  data TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS advice_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  trip_id TEXT,
  advice_id TEXT,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_likes (
  user_id TEXT NOT NULL,
  guide_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, guide_id)
);
CREATE TABLE IF NOT EXISTS user_favorites (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, ref_id)
);
CREATE TABLE IF NOT EXISTS user_follows (
  user_id TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, author)
);
`;
function openDb(dbPath = defaultDbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db2 = tursoUrl ? new Database(dbPath, {
    syncUrl: tursoUrl,
    authToken: tursoAuthToken,
    readYourWrites: true
  }) : new Database(dbPath);
  if (tursoUrl) {
    db2.sync();
    console.log(`\u6570\u636E\u5E93\uFF1ATurso embedded replica\uFF08\u672C\u5730\u7F13\u5B58 ${dbPath}\uFF09`);
  } else {
    db2.exec("PRAGMA journal_mode = WAL;");
    console.log(`\u6570\u636E\u5E93\uFF1A\u672C\u5730 SQLite\uFF08${dbPath}\uFF09`);
  }
  db2.exec(SCHEMA);
  const userColumns = new Set(
    db2.prepare("PRAGMA table_info(users)").all().map((col) => col.name)
  );
  if (!userColumns.has("email")) db2.exec("ALTER TABLE users ADD COLUMN email TEXT");
  if (!userColumns.has("password_hash")) db2.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
  db2.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL");
  return db2;
}
function hasContent(db2) {
  const row = db2.prepare("SELECT COUNT(*) AS n FROM cities").get();
  return Number(row?.n ?? 0) > 0;
}

// src/seed.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var here2 = path2.dirname(fileURLToPath2(import.meta.url));
var seedFile = path2.resolve(here2, "../seed/seed.json");
function loadSeed() {
  if (!fs2.existsSync(seedFile)) {
    throw new Error(`seed \u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${seedFile}\uFF0C\u8BF7\u5148\u5728 server \u76EE\u5F55\u8FD0\u884C npm run export-seed`);
  }
  return JSON.parse(fs2.readFileSync(seedFile, "utf8"));
}
function seedContent(db2, force = false) {
  if (!force && hasContent(db2)) return;
  const seed = loadSeed();
  db2.exec("BEGIN");
  try {
    db2.exec(
      "DELETE FROM cities; DELETE FROM city_contents; DELETE FROM guides; DELETE FROM spot_pages; DELETE FROM spot_fallbacks; DELETE FROM guide_comments; DELETE FROM search_index; DELETE FROM hot_searches;"
    );
    const insCity = db2.prepare("INSERT INTO cities (id, sort, data) VALUES (?, ?, ?)");
    Object.entries(seed.cities).forEach(([id, data], index) => {
      insCity.run(id, index, JSON.stringify(data));
    });
    const insContent = db2.prepare("INSERT INTO city_contents (city_id, data) VALUES (?, ?)");
    for (const [cityId, data] of Object.entries(seed.cityContents)) {
      insContent.run(cityId, JSON.stringify(data));
    }
    const insGuide = db2.prepare(
      "INSERT INTO guides (id, city_id, status, source, author_id, sort, data) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const guide of seed.guides) {
      insGuide.run(
        guide.id,
        guide.cityId ?? null,
        guide.status ?? "\u5DF2\u53D1\u5E03",
        guide.source ?? "seed",
        guide.authorId ?? null,
        guide.sort ?? 0,
        JSON.stringify(guide)
      );
    }
    const insComment = db2.prepare("INSERT INTO guide_comments (id, guide_id, sort, data) VALUES (?, ?, ?, ?)");
    for (const comment of seed.comments) {
      insComment.run(comment.id, comment.guideId, comment.sort, JSON.stringify(comment.data));
    }
    const insSpotPage = db2.prepare("INSERT INTO spot_pages (id, city_id, sort, data) VALUES (?, ?, ?, ?)");
    for (const page of seed.spotPages) {
      insSpotPage.run(page.id, page.cityId ?? null, page.sort ?? 0, JSON.stringify(page));
    }
    const insFallback = db2.prepare("INSERT INTO spot_fallbacks (spot_id, path) VALUES (?, ?)");
    for (const [spotId, target] of Object.entries(seed.spotFallbacks ?? {})) {
      insFallback.run(spotId, target);
    }
    const insSearch = db2.prepare("INSERT INTO search_index (id, sort, data) VALUES (?, ?, ?)");
    for (const item of seed.searchIndex) {
      insSearch.run(item.id, item.sort ?? 0, JSON.stringify(item));
    }
    const insHot = db2.prepare("INSERT INTO hot_searches (term, sort) VALUES (?, ?)");
    for (const item of seed.hotSearch) insHot.run(item.term, item.sort ?? 0);
    db2.exec("COMMIT");
  } catch (error) {
    db2.exec("ROLLBACK");
    throw error;
  }
}

// src/domain.ts
import fs3 from "node:fs";
import path3 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// ../web/src/data/content.ts
var IMG = {
  westLake: "/img/west-lake-card.jpg",
  westLakeWide: "/img/west-lake-wide.jpg",
  xihuFamily: "/img/xihu-family.jpg",
  louwailou: "/img/louwailou.jpg",
  lingyin: "/img/lingyin.jpg",
  hefang: "/img/hefang.jpg",
  chengdu: "/img/blue-tears.jpg",
  chengduFood: "/img/chengdu-food.jpg",
  suzhou: "/img/suzhou.jpg",
  chongqing: "/img/chongqing.jpg",
  // 灵隐寺 / 河坊街的横图与缩略图，供景点攻略页使用
  lingyinWide: "/img/lingyin-wide.jpg",
  lingyinA: "/img/lingyin-a.jpg",
  lingyinB: "/img/lingyin-b.jpg",
  hefangA: "/img/hefang-a.jpg",
  hefangB: "/img/hefang-b.jpg",
  // 各景点攻略页里避免重复的配图：殿宇、素斋、小吃、手作
  lingyinHall: "/img/lingyin-hall.jpg",
  lingyinFood: "/img/lingyin-food.jpg",
  hefangFood: "/img/hefang-food.jpg",
  hefangCraft: "/img/hefang-craft.jpg",
  // 各城市景点的独立图片，避免不同景点复用同一张图
  dujiangyan: "/img/blue-tears.jpg",
  kuanzhai: "/img/kuanzhai.jpg",
  zhuozhengyuan: "/img/zhuozhengyuan.jpg",
  liuyuan: "/img/liuyuan.jpg",
  hongyadong: "/img/hongyadong.jpg",
  qiansimen: "/img/qiansimen.jpg",
  // 第 2、3 天的景点各用真实照片
  xixi: "/img/xixi.jpg",
  longjing: "/img/longjing.jpg",
  jiuxi: "/img/jiuxi.jpg",
  songcheng: "/img/songcheng.jpg",
  qiantang: "/img/qiantang.jpg",
  xixiWide: "/img/xixi-wide.jpg",
  songchengWide: "/img/songcheng-wide.jpg",
  // 第 4 天：京杭大运河南端（拱宸桥、漕舫船、大兜路）
  gongchen: "/img/gongchen.jpg",
  canalBoat: "/img/canal-boat.jpg",
  dadu: "/img/dadu.jpg",
  canalWide: "/img/canal-wide.jpg",
  // 住宿：每天行程结束后的酒店
  hotel: "/img/hotel.jpg"
};
function isHotelPref(v) {
  return v === "\u8212\u9002\u578B" || v === "\u7ECF\u6D4E\u578B" || v === "\u6C11\u5BBF";
}
var DAYS_BASE = [
  {
    n: 1,
    label: "\u7B2C 1 \u5929",
    date: "12\u67085\u65E5",
    area: "\u897F\u6E56\u4E0E\u5468\u8FB9",
    summary: "\u6CBF\u6E56\u6162\u884C\uFF0C\u611F\u53D7\u676D\u5DDE\u7684\u6E56\u5149\u5C71\u8272",
    route: "\u897F\u6E56 \u2192 \u697C\u5916\u697C \u2192 \u7075\u9690\u5BFA \u2192 \u6CB3\u574A\u8857",
    duration: "\u5168\u5929",
    spots: [
      { id: "xihu", time: "09:00", name: "\u897F\u6E56", desc: "\u65AD\u6865 \xB7 \u6CBF\u6E56\u6F2B\u6B65", img: IMG.westLake, meta: "\u5EFA\u8BAE 2 \u5C0F\u65F6" },
      { id: "louwailou", time: "12:00", name: "\u697C\u5916\u697C\u5348\u9910", desc: "\u676D\u5E2E\u83DC \xB7 \u63A8\u8350\u5C1D\u8BD5\u897F\u6E56\u918B\u9C7C", img: IMG.louwailou, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "lingyin", time: "14:00", name: "\u7075\u9690\u5BFA", desc: "\u5343\u5E74\u53E4\u5239 \xB7 \u6E38\u73A9\u7EA6 1.5 \u5C0F\u65F6", img: IMG.lingyin, meta: "1.5 \u5C0F\u65F6" },
      { id: "hefang", time: "18:00", name: "\u6CB3\u574A\u8857", desc: "\u53E4\u8857\u591C\u666F \xB7 \u7F8E\u98DF\u5C0F\u5403", img: IMG.hefang, meta: "\u591C\u95F4" }
    ]
  },
  {
    n: 2,
    label: "\u7B2C 2 \u5929",
    date: "12\u67086\u65E5",
    area: "\u897F\u6EAA \xB7 \u9F99\u4E95\u6751",
    summary: "\u5728\u8336\u9999\u548C\u7EFF\u610F\u91CC\u653E\u6162\u811A\u6B65",
    route: "\u897F\u6EAA\u6E7F\u5730 \u2192 \u9F99\u4E95\u6751 \u2192 \u4E5D\u6EAA\u70DF\u6811",
    duration: "\u5168\u5929",
    spots: [
      { id: "xixi", time: "09:30", name: "\u897F\u6EAA\u6E7F\u5730", desc: "\u6447\u6A79\u8239 \xB7 \u82A6\u82C7\u8361", img: IMG.xixi, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "longjing", time: "14:00", name: "\u9F99\u4E95\u6751", desc: "\u8336\u5C71\u6563\u6B65 \xB7 \u54C1\u4E00\u676F\u660E\u524D\u9F99\u4E95", img: IMG.longjing, meta: "2 \u5C0F\u65F6" },
      { id: "jiuxi", time: "17:00", name: "\u4E5D\u6EAA\u70DF\u6811", desc: "\u6EAA\u6C34\u4E0E\u6797\u836B \xB7 \u8F7B\u677E\u6B65\u884C", img: IMG.jiuxi, meta: "1 \u5C0F\u65F6" }
    ]
  },
  {
    n: 3,
    label: "\u7B2C 3 \u5929",
    date: "12\u67087\u65E5",
    area: "\u5B8B\u57CE \xB7 \u94B1\u5858\u6C5F",
    summary: "\u6700\u540E\u4E00\u5929\u7559\u7ED9\u57CE\u5E02\u7684\u591C\u8272",
    route: "\u5B8B\u57CE \u2192 \u94B1\u5858\u6C5F\u591C\u6E38",
    duration: "\u534A\u5929 + \u591C\u6E38",
    spots: [
      { id: "songcheng", time: "14:00", name: "\u5B8B\u57CE", desc: "\u5343\u53E4\u60C5\u6F14\u51FA \xB7 \u63D0\u524D 30 \u5206\u949F\u5165\u573A", img: IMG.songcheng, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "qiantang", time: "19:00", name: "\u94B1\u5858\u6C5F\u591C\u6E38", desc: "\u6C5F\u9762\u591C\u666F \xB7 \u706F\u5149\u79C0", img: IMG.qiantang, meta: "1.5 \u5C0F\u65F6" }
    ]
  },
  {
    n: 4,
    label: "\u7B2C 4 \u5929",
    date: "12\u67088\u65E5",
    area: "\u8FD0\u6CB3 \xB7 \u6865\u897F",
    summary: "\u6CBF\u7740\u4EAC\u676D\u5927\u8FD0\u6CB3\u5357\u7AEF\uFF0C\u4ECE\u53E4\u6865\u8D70\u5230\u6C34\u5F04\u5802",
    route: "\u62F1\u5BB8\u6865 \u2192 \u6865\u897F\u5386\u53F2\u8857\u533A \u2192 \u8FD0\u6CB3\u6F15\u822B \u2192 \u5927\u515C\u8DEF",
    duration: "\u5168\u5929",
    spots: [
      { id: "gongchen", time: "09:30", name: "\u62F1\u5BB8\u6865 \xB7 \u6865\u897F\u8857\u533A", desc: "\u8FD0\u6CB3\u6700\u5357\u7AEF\u7684\u77F3\u62F1\u6865 \xB7 \u8001\u5F04\u5802", img: IMG.gongchen, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "canal-boat", time: "14:00", name: "\u8FD0\u6CB3\u6F15\u822B", desc: "\u62F1\u5BB8\u6865\u7801\u5934\u4E0A\u8239 \xB7 \u5750\u5230\u9999\u79EF\u5BFA", img: IMG.canalBoat, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "dadu", time: "17:00", name: "\u5927\u515C\u8DEF\u5386\u53F2\u8857\u533A", desc: "\u8FD0\u6CB3\u8FB9\u7684\u7D20\u98DF\u4E0E\u591C\u666F", img: IMG.dadu, meta: "\u508D\u665A" }
    ]
  }
];
var DAYS_UPDATED = DAYS_BASE.map((d) => {
  if (d.n !== 1) return d;
  return {
    ...d,
    summary: "\u897F\u6E56\u77ED\u7EBF \xB7 \u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u51CF\u5C11\u6B65\u884C",
    route: "\u897F\u6E56 \u2192 \u697C\u5916\u697C \u2192 \u7075\u9690\u5BFA \u2192 \u6CB3\u574A\u8857",
    spots: [
      { id: "xihu", time: "10:00", name: "\u897F\u6E56", desc: "\u65AD\u6865 \xB7 \u6CBF\u6E56\u6F2B\u6B65", img: IMG.westLake, meta: "\u6B65\u884C\u7EA6 800 \u7C73" },
      { id: "louwailou", time: "12:30", name: "\u697C\u5916\u697C\u5348\u9910", desc: "\u676D\u5E2E\u83DC \xB7 \u63A8\u8350\u5C1D\u8BD5\u897F\u6E56\u918B\u9C7C", img: IMG.louwailou, meta: "\u65F6\u95F4\u4E0D\u53D8" },
      { id: "lingyin", time: "14:30", name: "\u7075\u9690\u5BFA", desc: "\u5343\u5E74\u53E4\u5239 \xB7 \u51CF\u5C11\u9014\u4E2D\u5F92\u6B65", img: IMG.lingyin, meta: "1.5 \u5C0F\u65F6" },
      { id: "hefang", time: "17:30", name: "\u6CB3\u574A\u8857", desc: "\u53E4\u8857\u591C\u666F \xB7 \u7F8E\u98DF\u5C0F\u5403", img: IMG.hefang, meta: "\u591C\u95F4" }
    ]
  };
});
var GUIDES = [
  {
    id: "slow-3d",
    title: "\u676D\u5DDE3\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565",
    cardTitle: "\u676D\u5DDE3\u65E5\u6162\u6E38\u8DEF\u7EBF",
    author: "\u65C5\u884C\u5BB6\u5C0F\u9E7F",
    meta: "\u676D\u5DDE\u65C5\u884C \xB7 \u65C5\u9014\u7075\u611F",
    city: "\u676D\u5DDE",
    caption: "\u4ECE\u897F\u6E56\u51FA\u53D1\uFF0C\u7ED9\u81EA\u5DF1\u4E09\u5929\u597D\u597D\u653E\u677E",
    routeNote: "3 \u5929 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u60A0\u95F2\u6B65\u884C",
    img: IMG.westLake,
    likes: 1280,
    comments: 3,
    intro: "\u897F\u6E56\u3001\u7075\u9690\u5BFA\u4E0E\u53E4\u8857\uFF0C\u6162\u6162\u8D70\u8FDB\u676D\u5DDE",
    body: "\u897F\u6E56\u7684\u7F8E\u5728\u4E8E\u7559\u767D\u3002\u4E09\u5929\u91CC\u4E0D\u7528\u8D76\u8DEF\uFF0C\u628A\u6E05\u6668\u548C\u508D\u665A\u90FD\u7559\u7ED9\u6E56\u8FB9\u3002",
    routes: [
      { tag: "01", title: "\u897F\u6E56 \u2192 \u7075\u9690\u5BFA \u2192 \u6CB3\u574A\u8857", desc: "\u6E56\u5149\u5C71\u8272\u4E0E\u53E4\u8857\u5C0F\u5403" },
      { tag: "02", title: "\u897F\u6EAA\u6E7F\u5730 \u2192 \u9F99\u4E95\u6751", desc: "\u5728\u8336\u9999\u548C\u7EFF\u610F\u91CC\u6162\u6162\u8D70" },
      { tag: "03", title: "\u5B8B\u57CE \u2192 \u94B1\u5858\u6C5F\u591C\u6E38", desc: "\u6700\u540E\u4E00\u5929\u7559\u7ED9\u57CE\u5E02\u7684\u591C\u8272" }
    ]
  },
  {
    id: "chengdu-food",
    title: "\u6210\u90FD\u7F8E\u98DF\u611F\u609F",
    cardTitle: "\u6210\u90FD\u7F8E\u98DF\u611F\u609F",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u6210\u90FD\u65C5\u884C \xB7 \u7F8E\u98DF\u7075\u611F",
    city: "\u6210\u90FD",
    caption: "\u4ECE\u4E00\u7897\u706B\u9505\u5F00\u59CB\uFF0C\u628A\u6210\u90FD\u5403\u6210\u65E5\u5E38",
    routeNote: "1 \u5929 \xB7 \u7F8E\u98DF\u4E3A\u4E3B \xB7 \u591C\u95F4\u53EF\u901B",
    img: IMG.chengduFood,
    likes: 98,
    comments: 3,
    intro: "\u4ECE\u706B\u9505\u5230\u8857\u5934\u5C0F\u5403\uFF0C\u628A\u6210\u90FD\u7684\u8FA3\u4E0E\u6162\u90FD\u5403\u8FDB\u5FC3\u91CC",
    body: "\u6210\u90FD\u7684\u7F8E\u98DF\u4E0D\u53EA\u5728\u9910\u684C\u4E0A\uFF0C\u4E5F\u5728\u8857\u8FB9\u7684\u8336\u94FA\u548C\u591C\u5E02\u91CC\u3002\u6162\u4E00\u70B9\u5403\uFF0C\u624D\u80FD\u5C1D\u51FA\u5C42\u6B21\u3002",
    routes: [
      { tag: "01", title: "\u5BBD\u7A84\u5DF7\u5B50", desc: "\u5C0F\u5403\u4E0E\u8001\u8857\u95F2\u901B" },
      { tag: "02", title: "\u5EFA\u8BBE\u8DEF\u591C\u5E02", desc: "\u672C\u5730\u4EBA\u5E38\u53BB\u7684\u4E00\u7AD9" },
      { tag: "03", title: "\u90FD\u6C5F\u5830\u591C\u6E38", desc: "\u84DD\u773C\u6CEA\u591C\u666F" }
    ]
  },
  {
    id: "xihu-family",
    // 标题与景点页路线卡保持一致：点哪条，进去就是哪篇
    title: "\u5E26\u7238\u5988\u901B\u897F\u6E56\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
    // 攻略广场的卡片用短标题，长标题会把最后两个字挤成孤行；点进去仍是完整标题
    cardTitle: "\u5E26\u7238\u5988\u901B\u897F\u6E56",
    author: "\u963F\u5C9A",
    meta: "\u4EB2\u5B50\u51FA\u884C \xB7 \u534A\u65E5",
    city: "\u676D\u5DDE",
    caption: "\u5E26\u5C0F\u670B\u53CB\u770B\u897F\u6E56\uFF0C\u4E5F\u80FD\u8D70\u5F97\u5F88\u8F7B\u677E",
    routeNote: "\u534A\u65E5 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u63A5\u9A73\u5C11\u8D70\u8DEF",
    img: IMG.xihuFamily,
    likes: 860,
    comments: 3,
    intro: "\u7528\u63A5\u9A73\u548C\u6E38\u8239\u66FF\u4EE3\u957F\u8DDD\u79BB\u6B65\u884C\uFF0C\u534A\u5929\u4E5F\u80FD\u770B\u5230\u7CBE\u534E",
    body: "\u5E26\u5C0F\u670B\u53CB\u51FA\u95E8\uFF0C\u6700\u91CD\u8981\u7684\u662F\u628A\u4F53\u529B\u7559\u7ED9\u6700\u503C\u5F97\u770B\u7684\u5730\u65B9\u3002\u65AD\u6865\u5230\u767D\u5824\u5B89\u6392\u4E00\u6B21\u63A5\u9A73\uFF0C\u4E2D\u5348\u5728\u697C\u5916\u697C\u5750\u4E0B\u6162\u6162\u5403\u3002",
    routes: [
      { tag: "01", title: "\u65AD\u6865 \u2192 \u767D\u5824\uFF08\u63A5\u9A73\uFF09", desc: "\u5C11\u8D70\u7EA6 1.7 \u516C\u91CC" },
      { tag: "02", title: "\u697C\u5916\u697C \xB7 \u5348\u9910", desc: "\u9760\u7A97\u4F4D\u7F6E\u53EF\u4EE5\u770B\u6E56" },
      { tag: "03", title: "\u7075\u9690\u5BFA \xB7 \u4E0B\u5348", desc: "\u51CF\u5C11\u9014\u4E2D\u5F92\u6B65" }
    ]
  },
  {
    id: "ancient-walk",
    title: "\u53E4\u57CE\u6F2B\u6B65\u611F\u609F",
    cardTitle: "\u53E4\u57CE\u6F2B\u6B65\u611F\u609F",
    author: "\u5988\u5988\u53BB\u54EA\u513F",
    meta: "\u53E4\u57CE\u591C\u6E38 \xB7 \u706F\u4F1A",
    city: "\u676D\u5DDE",
    caption: "\u6CBF\u7740\u706F\u706B\u7684\u8857\u5DF7\uFF0C\u6162\u6162\u8D70\u5B8C\u4E00\u5EA7\u57CE",
    routeNote: "\u591C\u6E38 \xB7 \u6B65\u884C\u7EA6 2 \u5C0F\u65F6",
    img: IMG.hefang,
    likes: 77,
    comments: 3,
    intro: "\u6CBF\u7740\u706F\u706B\u7684\u8857\u5DF7\u6162\u6162\u8D70\uFF0C\u627E\u56DE\u65C5\u884C\u91CC\u7684\u70DF\u706B\u6C14",
    body: "\u591C\u8272\u91CC\u7684\u53E4\u8857\u6700\u9002\u5408\u6563\u6B65\u3002\u5E26\u4E00\u76CF\u706F\u3001\u4E70\u4E00\u4EFD\u5C0F\u5403\uFF0C\u628A\u884C\u7A0B\u7559\u7ED9\u5076\u7136\u9047\u89C1\u7684\u98CE\u666F\u3002",
    routes: [
      { tag: "01", title: "\u53E4\u57CE\u5899", desc: "\u508D\u665A\u767B\u57CE\u770B\u591C\u8272" },
      { tag: "02", title: "\u706F\u4F1A\u4E3B\u8857", desc: "\u8FB9\u8D70\u8FB9\u5403\uFF0C\u62CD\u7167\u597D\u770B" },
      { tag: "03", title: "\u6CB3\u574A\u8857", desc: "\u6536\u5C3E\u5C0F\u5403\u4E0E\u4F34\u624B\u793C" }
    ]
  }
];
var SPOT_GUIDES = [
  {
    id: "xihu-morning",
    title: "\u6E05\u6668\u65AD\u6865\u5230\u767D\u5824\uFF1A2 \u5C0F\u65F6\u6162\u8D70\u8DEF\u7EBF",
    author: "\u6797\u5C0F\u6EE1",
    meta: "\u676D\u5DDE \xB7 \u897F\u6E56 \xB7 \u6E05\u6668",
    city: "\u676D\u5DDE",
    caption: "\u65E9\u4E0A\u4E03\u70B9\u7684\u65AD\u6865\uFF0C\u6E56\u9762\u8FD8\u662F\u4EAE\u7684",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C 2.4 \u516C\u91CC \xB7 \u9002\u5408\u6E05\u6668",
    img: IMG.westLake,
    likes: 1200,
    comments: 3,
    intro: "\u4ECE\u65AD\u6865\u51FA\u53D1\u6CBF\u767D\u5824\u8D70\u5230\u5E73\u6E56\u79CB\u6708\uFF0C\u662F\u897F\u6E56\u6700\u8F7B\u677E\u7684\u6E05\u6668\u8DEF\u7EBF\u3002",
    body: "\u516D\u70B9\u534A\u5230\u4E03\u70B9\u534A\u4EBA\u6700\u5C11\uFF0C\u5149\u7EBF\u4ECE\u4E1C\u8FB9\u659C\u8FC7\u6765\uFF0C\u6E56\u9762\u4F1A\u6709\u4E00\u5C42\u8584\u96FE\u3002\u8D70\u5230\u5E73\u6E56\u79CB\u6708\u53EF\u4EE5\u5750\u4E0B\u559D\u676F\u8336\uFF0C\u518D\u6162\u6162\u7ED5\u56DE\u5B64\u5C71\u3002",
    routes: [
      { tag: "01", title: "\u65AD\u6865\u6B8B\u96EA \u2192 \u767D\u5824", desc: "\u6CBF\u6E56\u6B65\u884C\u7EA6 1.2 \u516C\u91CC\uFF0C\u9014\u4E2D\u6709\u4E09\u5904\u4E34\u6C34\u53F0\u9636" },
      { tag: "02", title: "\u5E73\u6E56\u79CB\u6708", desc: "\u5750\u4E0B\u559D\u676F\u8336\uFF0C\u5BF9\u5CB8\u5C31\u662F\u4FDD\u4FF6\u5854" },
      { tag: "03", title: "\u5B64\u5C71 \xB7 \u897F\u6CE0\u6865", desc: "\u7ED5\u5C9B 20 \u5206\u949F\uFF0C\u4ECE\u5317\u5C71\u8857\u51FA" }
    ]
  },
  {
    id: "xihu-food",
    title: "\u897F\u6E56\u8FB9 5 \u5BB6\u4E0D\u8E29\u96F7\u7684\u676D\u5E2E\u83DC",
    author: "\u9648\u4E00\u7897",
    meta: "\u676D\u5DDE \xB7 \u7F8E\u98DF \xB7 \u6E56\u8FB9",
    city: "\u676D\u5DDE",
    caption: "\u9760\u7A97\u7684\u4F4D\u7F6E\uFF0C\u6BD4\u70B9\u4EC0\u4E48\u83DC\u66F4\u8981\u7D27",
    routeNote: "1 \u5929 \xB7 \u7F8E\u98DF\u4E3A\u4E3B \xB7 \u5EFA\u8BAE\u63D0\u524D\u53D6\u53F7",
    img: IMG.louwailou,
    likes: 2300,
    comments: 3,
    intro: "\u897F\u6E56\u8FB9\u7684\u9910\u5385\u6392\u961F\u90FD\u957F\uFF0C\u8FD9 5 \u5BB6\u7684\u4F4D\u7F6E\u548C\u62DB\u724C\u83DC\u503C\u5F97\u7B49\u3002",
    body: "\u697C\u5916\u697C\u9760\u7A97\u7684\u4F4D\u5B50\u5341\u4E00\u70B9\u524D\u5230\u8FD8\u80FD\u5750\u4E0A\uFF0C\u897F\u6E56\u918B\u9C7C\u70B9\u534A\u6761\u5C31\u591F\u4E24\u4E2A\u4EBA\u5403\u3002\u60F3\u7701\u94B1\u53EF\u4EE5\u5F80\u6E56\u6EE8\u94F6\u6CF0\u91CC\u9762\u8D70\uFF0C\u540C\u4E00\u6279\u53A8\u5E08\u7684\u526F\u724C\u4EBA\u5747\u4FBF\u5B9C\u4E00\u534A\u3002",
    routes: [
      { tag: "01", title: "\u697C\u5916\u697C \xB7 \u5B64\u5C71\u8DEF", desc: "\u897F\u6E56\u918B\u9C7C\u3001\u9F99\u4E95\u867E\u4EC1\uFF0C\u9760\u7A97\u53EF\u770B\u6E56" },
      { tag: "02", title: "\u77E5\u5473\u89C2 \xB7 \u4EC1\u548C\u8DEF", desc: "\u5C0F\u7B3C\u4E0E\u732B\u8033\u6735\uFF0C\u7FFB\u53F0\u5FEB" },
      { tag: "03", title: "\u5F04\u5802\u91CC \xB7 \u5357\u5C71\u8DEF", desc: "\u4EBA\u5747 80 \u5DE6\u53F3\uFF0C\u9002\u5408\u5E26\u957F\u8F88" }
    ]
  },
  {
    id: "lingyin-morning",
    title: "\u7075\u9690\u5BFA + \u98DE\u6765\u5CF0\uFF1A2 \u5C0F\u65F6\u987A\u65F6\u9488\u8D70\u6CD5",
    author: "\u5BFA\u524D\u5C0F\u5468",
    meta: "\u676D\u5DDE \xB7 \u7075\u9690 \xB7 \u4E0A\u5348",
    city: "\u676D\u5DDE",
    caption: "\u5148\u770B\u98DE\u6765\u5CF0\u7684\u77F3\u523B\uFF0C\u518D\u8FDB\u5C71\u95E8",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C 1.6 \u516C\u91CC \xB7 \u53F0\u9636\u8F83\u591A",
    img: IMG.lingyin,
    likes: 960,
    comments: 3,
    intro: "\u7075\u9690\u5BFA\u548C\u98DE\u6765\u5CF0\u662F\u4E00\u5F20\u7968\u7684\u4E24\u4E2A\u90E8\u5206\uFF0C\u987A\u5E8F\u8D70\u53CD\u4F1A\u591A\u7ED5\u4E00\u5927\u5708\u3002",
    body: "\u4ECE\u98DE\u6765\u5CF0\u5165\u53E3\u8FDB\uFF0C\u5148\u770B\u9752\u6797\u6D1E\u53E3\u90A3\u4E00\u6392\u5B8B\u4EE3\u77F3\u523B\uFF0C\u518D\u6CBF\u6EAA\u6C34\u8D70\u5230\u7075\u9690\u5BFA\u5C71\u95E8\u3002\u8FDB\u5BFA\u4E4B\u540E\u4E00\u8DEF\u5411\u4E0A\uFF0C\u6700\u540E\u4ECE\u836F\u5E08\u6BBF\u4FA7\u95E8\u51FA\u6765\uFF0C\u6B63\u597D\u56DE\u5230\u8F66\u7AD9\u3002",
    routes: [
      { tag: "01", title: "\u98DE\u6765\u5CF0 \xB7 \u9752\u6797\u6D1E", desc: "\u5B8B\u4EE3\u77F3\u523B\u6700\u96C6\u4E2D\u7684\u4E00\u6BB5\uFF0C20 \u5206\u949F" },
      { tag: "02", title: "\u7075\u9690\u5BFA \xB7 \u5929\u738B\u6BBF\u5230\u836F\u5E08\u6BBF", desc: "\u4E00\u8DEF\u5411\u4E0A\uFF0C\u6BBF\u4E0E\u6BBF\u4E4B\u95F4\u662F\u53F0\u9636" },
      { tag: "03", title: "\u6C38\u798F\u5BFA \xB7 \u4E0B\u5C71", desc: "\u4ECE\u4FA7\u95E8\u51FA\u6765\uFF0C\u6CBF\u6EAA\u8D70\u56DE\u516C\u4EA4\u7AD9" }
    ]
  },
  {
    id: "lingyin-family",
    title: "\u5E26\u7238\u5988\u4E0A\u7075\u9690\uFF1A\u5C11\u722C\u53F0\u9636\u7684\u8DEF\u7EBF",
    author: "\u963F\u5C9A",
    meta: "\u676D\u5DDE \xB7 \u4EB2\u5B50 \xB7 \u534A\u65E5",
    city: "\u676D\u5DDE",
    caption: "\u628A\u53F0\u9636\u7559\u5728\u5FC5\u8981\u7684\u5730\u65B9",
    routeNote: "\u534A\u65E5 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u53F0\u9636\u5C11",
    img: IMG.lingyinHall,
    likes: 860,
    comments: 3,
    intro: "\u7075\u9690\u5BFA\u4F9D\u5C71\u800C\u5EFA\uFF0C\u5168\u8D70\u5B8C\u8981\u722C\u4E24\u767E\u591A\u7EA7\u53F0\u9636\uFF0C\u957F\u8F88\u5BB9\u6613\u7D2F\u3002",
    body: "\u5EFA\u8BAE\u53EA\u8D70\u5929\u738B\u6BBF\u3001\u5927\u96C4\u5B9D\u6BBF\u548C\u836F\u5E08\u6BBF\u4E09\u8FDB\uFF0C\u4E2D\u95F4\u5728\u51B7\u6CC9\u4EAD\u5750\u5341\u5206\u949F\u3002\u770B\u5B8C\u76F4\u63A5\u5750\u666F\u533A\u7535\u74F6\u8F66\u5230\u5C71\u95E8\uFF0C\u7701\u6389\u6700\u540E\u4E00\u6BB5\u4E0A\u5761\u3002",
    routes: [
      { tag: "01", title: "\u5C71\u95E8 \u2192 \u5929\u738B\u6BBF", desc: "\u5E73\u8DEF\uFF0C\u5148\u5728\u8FD9\u91CC\u79DF\u4E00\u628A\u4F1E" },
      { tag: "02", title: "\u5927\u96C4\u5B9D\u6BBF \xB7 \u51B7\u6CC9\u4EAD", desc: "\u4E2D\u95F4\u5750\u4E0B\u4F11\u606F 10 \u5206\u949F" },
      { tag: "03", title: "\u7535\u74F6\u8F66\u4E0B\u5C71", desc: "\u7EA6 5 \u5206\u949F\u4E00\u73ED\uFF0C\u7701\u6389\u4E0A\u5761" }
    ]
  },
  {
    id: "lingyin-food",
    title: "\u7075\u9690\u5BFA\u5468\u8FB9 4 \u5BB6\u7D20\u658B\u4E0E\u8336\u70B9",
    author: "\u8336\u70B9\u963F\u59E8",
    meta: "\u676D\u5DDE \xB7 \u7075\u9690 \xB7 \u7D20\u658B",
    city: "\u676D\u5DDE",
    caption: "\u5BFA\u91CC\u7684\u7D20\u9762\uFF0C\u6BD4\u60F3\u8C61\u4E2D\u597D\u5403",
    routeNote: "\u534A\u65E5 \xB7 \u7D20\u98DF \xB7 \u4EBA\u5747 30\u201380",
    img: IMG.lingyinFood,
    likes: 640,
    comments: 3,
    intro: "\u7075\u9690\u4E00\u5E26\u5403\u7D20\u5F88\u65B9\u4FBF\uFF0C\u4ECE\u5BFA\u5185\u658B\u5802\u5230\u5C71\u4E0B\u7684\u8336\u5BA4\u90FD\u503C\u5F97\u8BD5\u3002",
    body: "\u5BFA\u5185\u658B\u5802\u5341\u4E00\u70B9\u5F00\u996D\uFF0C\u7D20\u9762\u548C\u5C0F\u83DC\u6309\u4EFD\u53D6\uFF0C\u4EBA\u5C11\u7684\u65F6\u5019\u4E0D\u7528\u7B49\u3002\u5C71\u4E0B\u7684\u8336\u5BA4\u66F4\u5B89\u9759\uFF0C\u70B9\u4E00\u58F6\u9F99\u4E95\u914D\u7D20\u70B9\u5FC3\uFF0C\u5750\u4E00\u5C0F\u65F6\u4E5F\u6CA1\u4EBA\u8D76\u3002",
    routes: [
      { tag: "01", title: "\u7075\u9690\u5BFA\u658B\u5802", desc: "\u7D20\u9762 15 \u5143\uFF0C11:00 \u5F00\u996D" },
      { tag: "02", title: "\u6CD5\u559C\u5BFA \xB7 \u7D20\u997C", desc: "\u73B0\u70E4\u7684\u7D20\u6708\u997C\uFF0C\u4E0B\u5348\u4E09\u70B9\u51FA\u7089" },
      { tag: "03", title: "\u5929\u7AFA\u8DEF\u8336\u5BA4", desc: "\u4E00\u58F6\u9F99\u4E95\u914D\u7D20\u70B9\u5FC3\uFF0C\u4EBA\u5747 60" }
    ]
  },
  {
    id: "hefang-night",
    title: "\u6CB3\u574A\u8857 + \u5357\u5B8B\u5FA1\u8857\uFF1A1.5 \u5C0F\u65F6\u901B\u5403\u8DEF\u7EBF",
    author: "\u706F\u5F71",
    meta: "\u676D\u5DDE \xB7 \u6CB3\u574A\u8857 \xB7 \u591C\u6E38",
    city: "\u676D\u5DDE",
    caption: "\u706F\u7B3C\u4EAE\u8D77\u6765\u4E4B\u540E\uFF0C\u8857\u624D\u662F\u8FD9\u6761\u8857",
    routeNote: "1.5 \u5C0F\u65F6 \xB7 \u6B65\u884C 2 \u516C\u91CC \xB7 \u591C\u95F4",
    img: IMG.hefangA,
    likes: 780,
    comments: 3,
    intro: "\u6CB3\u574A\u8857\u548C\u5357\u5B8B\u5FA1\u8857\u662F\u5341\u5B57\u4EA4\u53C9\u7684\u4E24\u6761\u8857\uFF0C\u4E00\u6761\u70ED\u95F9\u4E00\u6761\u5B89\u9759\u3002",
    body: "\u4ECE\u5434\u5C71\u5E7F\u573A\u8FD9\u5934\u8FDB\u6CB3\u574A\u8857\uFF0C\u8D70\u5230\u5934\u53F3\u8F6C\u5C31\u662F\u5357\u5B8B\u5FA1\u8857\u3002\u6CB3\u574A\u8857\u9002\u5408\u8FB9\u8D70\u8FB9\u5403\uFF0C\u5FA1\u8857\u4E24\u4FA7\u662F\u8336\u9986\u548C\u65E7\u94FA\u5B50\uFF0C\u4EBA\u5C11\u4E00\u534A\u3002",
    routes: [
      { tag: "01", title: "\u5434\u5C71\u5E7F\u573A \u2192 \u6CB3\u574A\u8857", desc: "\u706F\u7B3C\u6700\u5BC6\u7684\u4E00\u6BB5\uFF0C\u62CD\u7167\u597D\u770B" },
      { tag: "02", title: "\u5357\u5B8B\u5FA1\u8857", desc: "\u53F3\u8F6C\u76F4\u8D70\uFF0C\u4E24\u4FA7\u662F\u8001\u5B57\u53F7" },
      { tag: "03", title: "\u9F13\u697C \xB7 \u6536\u5C3E", desc: "\u4ECE\u9F13\u697C\u51FA\uFF0C\u6253\u8F66\u6BD4\u539F\u8DEF\u8FD4\u56DE\u5FEB" }
    ]
  },
  {
    id: "hefang-food",
    title: "\u6CB3\u574A\u8857\u4E0D\u8E29\u96F7\u7684 5 \u5BB6\u5C0F\u5403",
    author: "\u5B9A\u80DC\u7CD5",
    meta: "\u676D\u5DDE \xB7 \u7F8E\u98DF \xB7 \u8857\u8FB9",
    city: "\u676D\u5DDE",
    caption: "\u6392\u961F\u7684\u672A\u5FC5\u597D\u5403\uFF0C\u770B\u672C\u5730\u4EBA\u4E70\u4EC0\u4E48",
    routeNote: "1 \u5C0F\u65F6 \xB7 \u8FB9\u8D70\u8FB9\u5403 \xB7 \u4EBA\u5747 40",
    img: IMG.hefangFood,
    likes: 1500,
    comments: 3,
    intro: "\u6CB3\u574A\u8857\u7684\u5C0F\u5403\u644A\u4F4D\u4EF7\u683C\u5DEE\u5F97\u8FDC\uFF0C\u540C\u4E00\u4EFD\u5B9A\u80DC\u7CD5\u80FD\u5DEE\u4E00\u500D\u3002",
    body: "\u4E3B\u8857\u4E2D\u6BB5\u7684\u644A\u4F4D\u6700\u8D35\uFF0C\u5F80\u5DF7\u5B50\u91CC\u8D70\u4E94\u5341\u7C73\u4EF7\u683C\u5C31\u4E0B\u6765\u4E86\u3002\u8471\u5305\u6867\u8981\u73B0\u505A\u7684\u624D\u8106\uFF0C\u51C9\u4E86\u4F1A\u5F88\u786C\uFF0C\u770B\u5230\u644A\u4E3B\u73B0\u538B\u518D\u4E70\u3002",
    routes: [
      { tag: "01", title: "\u5B9A\u80DC\u7CD5 \xB7 \u5DF7\u53E3\u8001\u644A", desc: "6 \u5143\u4E00\u4EFD\uFF0C\u4E3B\u8857\u5356 12" },
      { tag: "02", title: "\u8471\u5305\u6867", desc: "\u73B0\u538B\u73B0\u70E4\uFF0C\u8D81\u70ED\u5403" },
      { tag: "03", title: "\u9F99\u987B\u7CD6 \xB7 \u624B\u4F5C", desc: "\u53EF\u4EE5\u770B\u7740\u62C9\uFF0C\u9002\u5408\u5E26\u56DE\u5BB6" }
    ]
  },
  {
    id: "hefang-craft",
    title: "\u5E26\u5A03\u901B\u6CB3\u574A\u8857\uFF1A\u624B\u4F5C\u3001\u7CD6\u753B\u4E0E\u76AE\u5F71",
    author: "\u7CD6\u753B\u5E08\u5085",
    meta: "\u676D\u5DDE \xB7 \u4EB2\u5B50 \xB7 \u624B\u4F5C",
    city: "\u676D\u5DDE",
    caption: "\u8BA9\u5C0F\u670B\u53CB\u624B\u4E0A\u6709\u70B9\u4E8B\u505A",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u4E09\u5904\u4F53\u9A8C",
    img: IMG.hefangCraft,
    likes: 520,
    comments: 3,
    intro: "\u6CB3\u574A\u8857\u4E0A\u80FD\u52A8\u624B\u7684\u94FA\u5B50\u4E0D\u5C11\uFF0C\u8D70\u7D2F\u4E86\u6B63\u597D\u5750\u4E0B\u6765\u505A\u70B9\u4E1C\u897F\u3002",
    body: "\u7CD6\u753B\u644A\u5728\u8857\u4E2D\u6BB5\uFF0C\u5E08\u5085\u4F1A\u8BA9\u5B69\u5B50\u81EA\u5DF1\u8F6C\u76D8\u9009\u56FE\u6848\uFF1B\u76AE\u5F71\u9986\u5728\u5DF7\u5B50\u91CC\uFF0C\u4E00\u573A\u5341\u4E94\u5206\u949F\uFF0C\u7968\u4EF7\u4E0D\u8D35\u3002\u624B\u4F5C\u706F\u7B3C\u8981\u63D0\u524D\u4E00\u5929\u9884\u7EA6\u3002",
    routes: [
      { tag: "01", title: "\u7CD6\u753B\u644A \xB7 \u8F6C\u76D8", desc: "15 \u5143\u4E00\u652F\uFF0C\u73B0\u753B\u73B0\u5403" },
      { tag: "02", title: "\u76AE\u5F71\u9986", desc: "\u6574\u70B9\u4E00\u573A\uFF0C15 \u5206\u949F" },
      { tag: "03", title: "\u624B\u4F5C\u706F\u7B3C", desc: "\u9700\u63D0\u524D\u4E00\u5929\u9884\u7EA6\uFF0C\u7EA6 60 \u5143" }
    ]
  },
  /* ---------- 第 2 天：西溪湿地（含龙井村、九溪） ---------- */
  {
    id: "xixi-boat",
    title: "\u897F\u6EAA\u6E7F\u5730\u6447\u6A79\u8239\uFF1A\u534A\u65E5\u6162\u6E38\u8DEF\u7EBF",
    author: "\u6447\u6A79\u5E08\u5085",
    meta: "\u676D\u5DDE \xB7 \u897F\u6EAA \xB7 \u4E0A\u5348",
    city: "\u676D\u5DDE",
    caption: "\u4ECE\u5468\u5BB6\u6751\u4E0A\u8239\uFF0C\u6C34\u9762\u6BD4\u5CB8\u4E0A\u5B89\u9759\u5F97\u591A",
    routeNote: "\u534A\u65E5 \xB7 \u8239\u884C 1.5 \u5C0F\u65F6 \xB7 \u82A6\u82C7\u8361",
    img: IMG.xixi,
    likes: 880,
    comments: 3,
    intro: "\u897F\u6EAA\u7684\u7CBE\u534E\u5728\u6C34\u4E0A\uFF0C\u8D70\u6808\u9053\u770B\u4E0D\u5230\u82A6\u82C7\u6DF1\u5904\u7684\u90A3\u4E00\u6BB5\u3002",
    body: "\u4ECE\u5468\u5BB6\u6751\u7801\u5934\u4E70\u8239\u7968\uFF0C\u6447\u6A79\u8239\u4E00\u6761\u5750\u516D\u4EBA\uFF0C\u6BD4\u7535\u74F6\u8239\u6162\u4F46\u80FD\u62D0\u8FDB\u7A84\u6CB3\u9053\u3002\u5341\u70B9\u524D\u4E0A\u8239\u6C34\u9762\u6700\u9759\uFF0C\u79CB\u5929\u82A6\u82C7\u4E00\u7247\u767D\uFF0C\u8239\u5DE5\u4F1A\u6307\u7ED9\u4F60\u770B\u767D\u9E6D\u843D\u7684\u5730\u65B9\u3002",
    routes: [
      { tag: "01", title: "\u5468\u5BB6\u6751\u7801\u5934 \u2192 \u82A6\u82C7\u8361", desc: "\u8239\u884C\u7EA6 40 \u5206\u949F\uFF0C\u4E2D\u9014\u4E0D\u505C\u8239" },
      { tag: "02", title: "\u6DF1\u6F6D\u53E3 \xB7 \u4E0A\u5CB8", desc: "\u8001\u8857\u4E0E\u67FF\u5B50\u6811\uFF0C\u8D70 20 \u5206\u949F" },
      { tag: "03", title: "\u56DE\u7A0B\u6362\u7535\u74F6\u8239", desc: "\u7EA6 15 \u5206\u949F\u56DE\u5230\u5468\u5BB6\u6751" }
    ]
  },
  {
    id: "xixi-longjing",
    title: "\u897F\u6EAA + \u9F99\u4E95\u6751\uFF1A\u4E00\u5929\u91CC\u559D\u4E24\u6B21\u8336",
    author: "\u8336\u5C71\u5BA2",
    meta: "\u676D\u5DDE \xB7 \u897F\u6EAA \xB7 \u9F99\u4E95",
    city: "\u676D\u5DDE",
    caption: "\u4E0A\u5348\u5728\u6C34\u4E0A\uFF0C\u4E0B\u5348\u5728\u8336\u5C71\u4E0A",
    routeNote: "1 \u5929 \xB7 \u4E24\u5904\u63A5\u9A73 \xB7 \u6B65\u884C 3 \u516C\u91CC",
    img: IMG.longjing,
    likes: 720,
    comments: 3,
    intro: "\u897F\u6EAA\u548C\u9F99\u4E95\u6751\u9694\u7740\u534A\u4E2A\u897F\u6E56\uFF0C\u4E00\u5929\u8D70\u5B8C\u8981\u7B97\u597D\u63A5\u9A73\u3002",
    body: "\u4E0A\u5348\u5728\u897F\u6EAA\u5750\u8239\uFF0C\u4E2D\u5348\u56DE\u5E02\u533A\u5403\u4E2A\u9762\uFF0C\u4E0B\u5348\u6253\u8F66\u5230\u9F99\u4E95\u6751\u3002\u8336\u5C71\u6B65\u9053\u4ECE\u6751\u53E3\u4E00\u76F4\u901A\u5230\u4E5D\u6EAA\uFF0C\u4E00\u8DEF\u4E0B\u5761\uFF0C\u8D70\u8D77\u6765\u4E0D\u7D2F\u3002",
    routes: [
      { tag: "01", title: "\u897F\u6EAA \xB7 \u4E0A\u5348", desc: "\u6447\u6A79\u8239 + \u6DF1\u6F6D\u53E3\uFF0C\u7EA6 3 \u5C0F\u65F6" },
      { tag: "02", title: "\u9F99\u4E95\u6751 \xB7 \u8336\u5C71", desc: "\u6751\u53E3\u8336\u519C\u53EF\u5E26\u901B\uFF0C\u4E00\u58F6 30 \u8D77" },
      { tag: "03", title: "\u4E5D\u6EAA\u70DF\u6811 \xB7 \u4E0B\u5C71", desc: "\u6CBF\u6EAA\u8D70 40 \u5206\u949F\uFF0C\u51FA\u53E3\u6709\u516C\u4EA4" }
    ]
  },
  {
    id: "xixi-family",
    title: "\u5E26\u5A03\u901B\u897F\u6EAA\uFF1A\u63A8\u8F66\u80FD\u8D70\u7684\u8DEF\u7EBF",
    author: "\u8C46\u8C46\u5988",
    meta: "\u676D\u5DDE \xB7 \u897F\u6EAA \xB7 \u4EB2\u5B50",
    city: "\u676D\u5DDE",
    caption: "\u8239\u5750\u4E00\u534A\uFF0C\u6808\u9053\u8D70\u4E00\u534A\uFF0C\u5C0F\u670B\u53CB\u4E0D\u95F9",
    routeNote: "\u534A\u65E5 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u63A8\u8F66\u53EF\u884C",
    img: IMG.jiuxi,
    likes: 460,
    comments: 3,
    intro: "\u897F\u6EAA\u7684\u6808\u9053\u5E73\u6574\uFF0C\u63A8\u8F66\u80FD\u8D70\uFF0C\u4F46\u5750\u8239\u66F4\u7701\u529B\u3002",
    body: "\u5EFA\u8BAE\u53EA\u5750\u5355\u7A0B\u8239\uFF0C\u4ECE\u5468\u5BB6\u6751\u5230\u6DF1\u6F6D\u53E3\u4E0A\u5CB8\uFF0C\u518D\u6CBF\u6808\u9053\u6162\u6162\u8D70\u56DE\u6765\u3002\u8DEF\u4E0A\u6709\u89C2\u9E1F\u4EAD\uFF0C\u53EF\u4EE5\u505C\u4E0B\u6765\u6570\u6C34\u9E1F\uFF0C\u5C0F\u670B\u53CB\u80FD\u5B89\u9759\u5F88\u4E45\u3002",
    routes: [
      { tag: "01", title: "\u5355\u7A0B\u6447\u6A79\u8239", desc: "\u516D\u4EBA\u4E00\u8239\uFF0C\u5B69\u5B50\u8981\u7A7F\u6551\u751F\u8863" },
      { tag: "02", title: "\u6DF1\u6F6D\u53E3 \xB7 \u8001\u8857", desc: "\u6709\u67FF\u5B50\u548C\u7C73\u7CD5\uFF0C\u53EF\u4F11\u606F 30 \u5206\u949F" },
      { tag: "03", title: "\u6808\u9053\u56DE\u7A0B", desc: "\u63A8\u8F66\u53EF\u884C\uFF0C\u7EA6 1.2 \u516C\u91CC" }
    ]
  },
  /* ---------- 第 3 天：宋城（含钱塘江夜游） ---------- */
  {
    id: "songcheng-show",
    title: "\u5B8B\u57CE\u5343\u53E4\u60C5\uFF1A\u4E00\u573A\u6F14\u51FA\u7684\u597D\u4F4D\u7F6E",
    author: "\u770B\u620F\u7684",
    meta: "\u676D\u5DDE \xB7 \u5B8B\u57CE \xB7 \u4E0B\u5348",
    city: "\u676D\u5DDE",
    caption: "\u63D0\u524D\u534A\u5C0F\u65F6\u8FDB\u573A\uFF0C\u4E2D\u533A\u4E03\u6392\u6700\u8212\u670D",
    routeNote: "3 \u5C0F\u65F6 \xB7 \u6F14\u51FA 1 \u5C0F\u65F6 \xB7 \u63D0\u524D\u5165\u573A",
    img: IMG.songcheng,
    likes: 1100,
    comments: 3,
    intro: "\u5B8B\u57CE\u95E8\u7968\u542B\u6F14\u51FA\uFF0C\u4F4D\u7F6E\u662F\u5148\u5230\u5148\u5F97\uFF0C\u8FDB\u573A\u65F6\u95F4\u6BD4\u5EA7\u4F4D\u53F7\u66F4\u5173\u952E\u3002",
    body: "\u6F14\u51FA\u4E00\u5929\u591A\u573A\uFF0C14:00 \u90A3\u573A\u4EBA\u6700\u591A\u3002\u63D0\u524D 30 \u5206\u949F\u8FDB\u573A\u80FD\u6311\u5230\u4E2D\u533A\u4E03\u6392\u5DE6\u53F3\uFF0C\u592A\u9760\u524D\u8981\u4EF0\u5934\uFF0C\u592A\u9760\u540E\u770B\u4E0D\u6E05\u6C34\u821E\u53F0\u3002\u6F14\u51FA\u524D\u5728\u56ED\u533A\u91CC\u901B\u4E00\u5C0F\u65F6\u521A\u597D\u3002",
    routes: [
      { tag: "01", title: "\u56ED\u533A \xB7 \u5E02\u4E95\u8857", desc: "\u5165\u573A\u540E\u5148\u901B\uFF0C\u7EA6 50 \u5206\u949F" },
      { tag: "02", title: "\u5343\u53E4\u60C5 \xB7 14:00 \u573A", desc: "\u63D0\u524D 30 \u5206\u949F\u8FDB\u573A\u9009\u5EA7" },
      { tag: "03", title: "\u8679\u6865 \xB7 \u6536\u5C3E", desc: "\u6F14\u51FA\u540E\u4ECE\u8679\u6865\u51FA\u56ED\uFF0C\u4EBA\u5C11" }
    ]
  },
  {
    id: "songcheng-night",
    title: "\u5B8B\u57CE + \u94B1\u5858\u6C5F\u591C\u6E38\uFF1A\u628A\u591C\u665A\u7528\u6EE1",
    author: "\u6C5F\u8FB9\u6563\u6B65",
    meta: "\u676D\u5DDE \xB7 \u5B8B\u57CE \xB7 \u591C\u6E38",
    city: "\u676D\u5DDE",
    caption: "\u770B\u5B8C\u6F14\u51FA\uFF0C\u6B63\u597D\u8D76\u4E0A\u6C5F\u8FB9\u7684\u706F",
    routeNote: "\u591C\u6E38 \xB7 \u5B8B\u57CE\u5230\u6C5F\u8FB9 20 \u5206\u949F",
    img: IMG.qiantang,
    likes: 940,
    comments: 3,
    intro: "\u5B8B\u57CE\u5728\u4E4B\u6C5F\u8DEF\uFF0C\u79BB\u6C5F\u8FB9\u53EA\u6709\u4E8C\u5341\u5206\u949F\u8F66\u7A0B\uFF0C\u591C\u6E38\u63A5\u5F97\u521A\u597D\u3002",
    body: "\u6F14\u51FA 15:10 \u7ED3\u675F\uFF0C\u51FA\u56ED\u6253\u8F66\u5230\u6C5F\u8FB9\u7801\u5934\uFF0C19:00 \u7684\u591C\u6E38\u8239\u8FD8\u6709\u4E00\u4E2A\u591A\u5C0F\u65F6\u53EF\u4EE5\u5403\u665A\u996D\u3002\u8239\u4E0A\u98CE\u5927\uFF0C\u79CB\u5929\u8981\u5E26\u4EF6\u5916\u5957\u3002",
    routes: [
      { tag: "01", title: "\u5B8B\u57CE \u2192 \u4E4B\u6C5F\u8DEF", desc: "\u6253\u8F66\u7EA6 15 \u5206\u949F\uFF0C\u907F\u5F00\u665A\u9AD8\u5CF0" },
      { tag: "02", title: "\u6C5F\u8FB9\u665A\u996D", desc: "\u7801\u5934\u9644\u8FD1\u6709\u51E0\u5BB6\u6C5F\u9C9C\u9986" },
      { tag: "03", title: "19:00 \u591C\u6E38\u8239", desc: "\u5168\u7A0B 1.5 \u5C0F\u65F6\uFF0C\u770B\u4E24\u5CB8\u706F\u5149" }
    ]
  },
  {
    id: "songcheng-family",
    title: "\u5E26\u5C0F\u670B\u53CB\u901B\u5B8B\u57CE\uFF1A\u4E09\u5904\u5FC5\u73A9",
    author: "\u679C\u679C\u7238",
    meta: "\u676D\u5DDE \xB7 \u5B8B\u57CE \xB7 \u4EB2\u5B50",
    city: "\u676D\u5DDE",
    caption: "\u6F14\u51FA\u4E4B\u5916\uFF0C\u5C0F\u670B\u53CB\u66F4\u559C\u6B22\u52A8\u624B\u7684\u90A3\u51E0\u5904",
    routeNote: "3 \u5C0F\u65F6 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u4E24\u573A\u6F14\u51FA",
    img: IMG.songchengWide,
    likes: 380,
    comments: 3,
    intro: "\u5B8B\u57CE\u56ED\u533A\u4E0D\u5927\uFF0C\u5E26\u5A03\u4E00\u5929\u4E0D\u7528\u8D76\uFF0C\u6311\u4E09\u5904\u5C31\u591F\u3002",
    body: "\u5E02\u4E95\u8857\u7684\u629B\u7EE3\u7403\u548C\u76AE\u5F71\u620F\u5C0F\u670B\u53CB\u770B\u5F97\u4F4F\uFF0C\u6C34\u4E0A\u8868\u6F14\u5728\u8679\u6865\u8FB9\uFF0C\u7AD9\u7740\u770B\u5341\u5206\u949F\u4E5F\u4E0D\u7D2F\u3002\u6F14\u51FA\u97F3\u91CF\u504F\u5927\uFF0C\u6015\u5435\u7684\u5B69\u5B50\u53EF\u4EE5\u5750\u540E\u6392\u3002",
    routes: [
      { tag: "01", title: "\u5E02\u4E95\u8857 \xB7 \u629B\u7EE3\u7403", desc: "\u6574\u70B9\u4E00\u573A\uFF0C10 \u5206\u949F" },
      { tag: "02", title: "\u8679\u6865 \xB7 \u6C34\u4E0A\u8868\u6F14", desc: "\u6865\u8FB9\u7AD9\u7740\u770B\uFF0C\u6CE8\u610F\u522B\u6324" },
      { tag: "03", title: "\u5343\u53E4\u60C5 \xB7 \u540E\u6392", desc: "\u6015\u5435\u5750\u540E\u6392\uFF0C\u97F3\u91CF\u5C0F\u4E00\u4E9B" }
    ]
  },
  /* ---------- 第 4 天：京杭大运河南端（拱宸桥 / 漕舫 / 大兜路） ---------- */
  {
    id: "canal-oldstreet",
    title: "\u62F1\u5BB8\u6865\u4E0E\u6865\u897F\uFF1A1.5 \u5C0F\u65F6\u8001\u5F04\u5802\u8D70\u6CD5",
    author: "\u6865\u897F\u8001\u90BB",
    meta: "\u676D\u5DDE \xB7 \u8FD0\u6CB3 \xB7 \u4E0A\u5348",
    city: "\u676D\u5DDE",
    caption: "\u5148\u4E0A\u6865\u770B\u8FD0\u6CB3\uFF0C\u518D\u94BB\u8FDB\u6865\u897F\u7684\u5DF7\u5B50",
    routeNote: "1.5 \u5C0F\u65F6 \xB7 \u6865\u4E0A + \u8857\u533A \xB7 \u6B65\u884C 1 \u516C\u91CC",
    img: IMG.gongchen,
    likes: 720,
    comments: 3,
    intro: "\u62F1\u5BB8\u6865\u662F\u4EAC\u676D\u5927\u8FD0\u6CB3\u6700\u5357\u7AEF\u7684\u5730\u6807\uFF0C\u6865\u672C\u8EAB\u5341\u5206\u949F\u5C31\u770B\u5B8C\uFF0C\u597D\u901B\u7684\u662F\u6865\u897F\u90A3\u4E00\u7247\u3002",
    body: "\u4E0A\u5348\u4E5D\u70B9\u534A\u5230\u6865\u4E1C\uFF0C\u5148\u4E0A\u6865\u8D70\u5230\u4E2D\u95F4\u770B\u8239\uFF0C\u518D\u4E0B\u5230\u6865\u897F\u3002\u6865\u5F04\u8857\u3001\u5C0F\u6CB3\u8DEF\u4E00\u5E26\u8FD8\u7559\u7740\u6E05\u672B\u6C11\u521D\u7684\u91CC\u5F04\uFF0C\u767D\u5899\u6728\u95E8\uFF0C\u5F88\u591A\u8001\u4F4F\u6237\u5728\u95E8\u53E3\u6652\u592A\u9633\u3002\u8D70\u7D2F\u4E86\u5728\u8857\u533A\u91CC\u7684\u8336\u9986\u5750\u4E00\u4F1A\u513F\uFF0C\u4E00\u58F6\u9F99\u4E95\u4E09\u5341\u5757\u3002",
    routes: [
      { tag: "01", title: "\u62F1\u5BB8\u6865 \xB7 \u6865\u5FC3", desc: "\u7AD9\u4E2D\u95F4\u770B\u8239\u6765\u8239\u5F80\uFF0C10 \u5206\u949F" },
      { tag: "02", title: "\u6865\u897F \xB7 \u6865\u5F04\u8857", desc: "\u8001\u91CC\u5F04\u4E0E\u624B\u4F5C\u5C0F\u5E97\uFF0C\u7EA6 40 \u5206\u949F" },
      { tag: "03", title: "\u8FD0\u6CB3\u8FB9\u8336\u9986", desc: "\u4E34\u6C34\u5EA7\u4F4D\uFF0C\u4E00\u58F6\u8336 30 \u5143\u5DE6\u53F3" }
    ]
  },
  {
    id: "canal-boat-ride",
    title: "\u62F1\u5BB8\u6865\u5750\u6F15\u822B\u5230\u9999\u79EF\u5BFA\uFF1A\u6C34\u4E0A 40 \u5206\u949F",
    author: "\u8239\u8001\u5927",
    meta: "\u676D\u5DDE \xB7 \u8FD0\u6CB3 \xB7 \u4E0B\u5348",
    city: "\u676D\u5DDE",
    caption: "\u4ECE\u6865\u5E95\u4E0B\u7A7F\u8FC7\u53BB\uFF0C\u6BD4\u5728\u5CB8\u4E0A\u770B\u6709\u610F\u601D",
    routeNote: "1.5 \u5C0F\u65F6 \xB7 \u5355\u7A0B\u8239 \xB7 \u62F1\u5BB8\u6865\u7801\u5934",
    img: IMG.canalBoat,
    likes: 640,
    comments: 3,
    intro: "\u8FD0\u6CB3\u7684\u6C34\u4E0A\u5DF4\u58EB\u6BD4\u60F3\u8C61\u4E2D\u4FBF\u5B9C\uFF0C\u62F1\u5BB8\u6865\u5230\u9999\u79EF\u5BFA\u8FD9\u4E00\u6BB5\u6700\u50CF\u8001\u676D\u5DDE\u3002",
    body: "\u62F1\u5BB8\u6865\u7801\u5934\u5728\u6865\u897F\u4FA7\uFF0C\u4E0B\u5348\u4E24\u70B9\u6709\u4E00\u73ED\u3002\u8239\u662F\u6728\u58F3\u6F15\u822B\uFF0C\u5750\u4E8C\u5341\u6765\u4EBA\uFF0C\u4ECE\u62F1\u5BB8\u6865\u5E95\u4E0B\u7A7F\u8FC7\u53BB\uFF0C\u4E00\u8DEF\u80FD\u770B\u89C1\u8D27\u8239\u3001\u6D17\u8863\u7684\u7801\u5934\u548C\u5CB8\u8FB9\u7684\u9999\u6A1F\u3002\u5230\u9999\u79EF\u5BFA\u4E0A\u5CB8\u5927\u7EA6\u56DB\u5341\u5206\u949F\uFF0C\u8239\u7968\u51E0\u5757\u94B1\uFF0C\u5237\u516C\u4EA4\u5361\u4E5F\u884C\u3002",
    routes: [
      { tag: "01", title: "\u62F1\u5BB8\u6865\u7801\u5934", desc: "\u6865\u897F\u4FA7\u4E0B\u53F0\u9636\uFF0C\u63D0\u524D 10 \u5206\u949F\u5230" },
      { tag: "02", title: "\u7A7F\u6865\u6D1E \xB7 \u5317\u4E0A", desc: "\u8239\u884C\u7EA6 40 \u5206\u949F\uFF0C\u9760\u7A97\u5750" },
      { tag: "03", title: "\u9999\u79EF\u5BFA \xB7 \u4E0A\u5CB8", desc: "\u4E0A\u5CB8\u5C31\u662F\u5927\u515C\u8DEF\u8857\u533A" }
    ]
  },
  {
    id: "canal-dadu",
    title: "\u5927\u515C\u8DEF\u7D20\u98DF\u5730\u56FE\uFF1A\u8FD0\u6CB3\u8FB9\u5403\u4E00\u987F\u6162\u665A\u996D",
    author: "\u7D20\u658B\u5BA2",
    meta: "\u676D\u5DDE \xB7 \u8FD0\u6CB3 \xB7 \u508D\u665A",
    city: "\u676D\u5DDE",
    caption: "\u9999\u79EF\u5BFA\u65C1\u7684\u7D20\u658B\uFF0C\u508D\u665A\u706F\u4EAE\u8D77\u6765\u6700\u597D\u770B",
    routeNote: "\u665A\u9910 \xB7 \u7D20\u98DF\u4E3A\u4E3B \xB7 \u4EBA\u5747 60 \u5DE6\u53F3",
    img: IMG.dadu,
    likes: 480,
    comments: 3,
    intro: "\u5927\u515C\u8DEF\u4E00\u6761\u8857\u5927\u534A\u662F\u7D20\u98DF\u9986\uFF0C\u548C\u9999\u79EF\u5BFA\u7684\u9999\u706B\u662F\u4E00\u5957\u7684\u3002",
    body: "\u4ECE\u9999\u79EF\u5BFA\u51FA\u6765\u5F80\u5357\u8D70\u5C31\u662F\u5927\u515C\u8DEF\uFF0C\u6CBF\u6CB3\u4E00\u6392\u6728\u697C\uFF0C\u508D\u665A\u706F\u7B3C\u4EAE\u8D77\u6765\u5F88\u597D\u770B\u3002\u7D20\u98DF\u9986\u4EBA\u5747\u516D\u5341\u4E0A\u4E0B\uFF0C\u83CC\u83C7\u6C64\u548C\u7D20\u70E7\u9E45\u662F\u5E38\u70B9\u7684\u3002\u60F3\u5403\u5F97\u7B80\u5355\u4E9B\uFF0C\u8857\u53E3\u4E5F\u6709\u9762\u9986\u548C\u5C0F\u9984\u9968\u3002\u5403\u5B8C\u6CBF\u6CB3\u8D70\u56DE\u62F1\u5BB8\u6865\u5927\u7EA6\u4E8C\u5341\u5206\u949F\u3002",
    routes: [
      { tag: "01", title: "\u9999\u79EF\u5BFA \xB7 \u95E8\u53E3", desc: "\u5BFA\u9662 17:00 \u5173\u95E8\uFF0C\u5148\u770B\u4E00\u773C" },
      { tag: "02", title: "\u5927\u515C\u8DEF \xB7 \u7D20\u98DF\u9986", desc: "\u4EBA\u5747 60\uFF0C\u7D20\u70E7\u9E45\u503C\u5F97\u70B9" },
      { tag: "03", title: "\u6CBF\u6CB3\u8D70\u56DE\u6865\u4E0A", desc: "\u7EA6 20 \u5206\u949F\uFF0C\u770B\u4E24\u5CB8\u706F\u5F71" }
    ]
  }
];
var ALL_GUIDES = [...GUIDES, ...SPOT_GUIDES];
var SEARCH_INDEX = [
  { id: "c-hz", kind: "\u57CE\u5E02", name: "\u676D\u5DDE", meta: "\u897F\u6E56 \xB7 \u7075\u9690\u5BFA \xB7 \u6CB3\u574A\u8857 \xB7 3 \u5929 2 \u665A", img: IMG.westLake, to: "/city/hangzhou" },
  { id: "c-cd", kind: "\u57CE\u5E02", name: "\u6210\u90FD", meta: "\u90FD\u6C5F\u5830 \xB7 \u84DD\u773C\u6CEA\u591C\u666F \xB7 \u7F8E\u98DF\u4E4B\u90FD", img: IMG.chengdu, to: "/city/chengdu" },
  { id: "c-sz", kind: "\u57CE\u5E02", name: "\u82CF\u5DDE", meta: "\u62D9\u653F\u56ED \xB7 \u7559\u56ED \xB7 \u6C5F\u5357\u56ED\u6797", img: IMG.suzhou, to: "/city/suzhou" },
  { id: "c-cq", kind: "\u57CE\u5E02", name: "\u91CD\u5E86", meta: "\u6D2A\u5D16\u6D1E \xB7 \u5343\u53AE\u95E8\u5927\u6865 \xB7 \u5C71\u57CE\u591C\u666F", img: IMG.chongqing, to: "/city/chongqing" },
  { id: "s-xihu", kind: "\u666F\u70B9", name: "\u897F\u6E56", meta: "\u676D\u5DDE \xB7 \u6E56\u5149\u5C71\u8272 \xB7 \u5EFA\u8BAE 2 \u5C0F\u65F6", img: IMG.westLake, to: "/spot/xihu/guides" },
  { id: "s-lingyin", kind: "\u666F\u70B9", name: "\u7075\u9690\u5BFA", meta: "\u676D\u5DDE \xB7 \u5343\u5E74\u53E4\u5239 \xB7 1.5 \u5C0F\u65F6", img: IMG.lingyin, to: "/spot/lingyin/guides" },
  { id: "s-hefang", kind: "\u666F\u70B9", name: "\u6CB3\u574A\u8857", meta: "\u676D\u5DDE \xB7 \u53E4\u8857\u591C\u666F \xB7 \u7F8E\u98DF\u5C0F\u5403", img: IMG.hefang, to: "/spot/hefang/guides" },
  { id: "s-xixi", kind: "\u666F\u70B9", name: "\u897F\u6EAA\u6E7F\u5730", meta: "\u676D\u5DDE \xB7 \u6447\u6A79\u8239 \xB7 \u82A6\u82C7\u8361", img: IMG.xixi, to: "/spot/xixi/guides" },
  { id: "s-songcheng", kind: "\u666F\u70B9", name: "\u5B8B\u57CE", meta: "\u676D\u5DDE \xB7 \u5343\u53E4\u60C5 \xB7 \u63A5\u94B1\u5858\u6C5F\u591C\u6E38", img: IMG.songcheng, to: "/spot/songcheng/guides" },
  { id: "s-gongchen", kind: "\u666F\u70B9", name: "\u62F1\u5BB8\u6865", meta: "\u676D\u5DDE \xB7 \u8FD0\u6CB3\u6700\u5357\u7AEF \xB7 \u6865\u897F\u8857\u533A", img: IMG.gongchen, to: "/spot/gongchen/guides" },
  { id: "s-dujiangyan", kind: "\u666F\u70B9", name: "\u90FD\u6C5F\u5830", meta: "\u6210\u90FD \xB7 \u84DD\u773C\u6CEA\u591C\u666F \xB7 \u591C\u6E38", img: IMG.chengdu, to: "/city/chengdu" },
  { id: "g-slow", kind: "\u653B\u7565", name: "\u676D\u5DDE3\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565", meta: "\u65C5\u884C\u5BB6\u5C0F\u9E7F \xB7 3 \u5929 \xB7 \u6536\u85CF 1.2k", img: IMG.westLake, to: "/guides/slow-3d" },
  { id: "g-chengdu", kind: "\u653B\u7565", name: "\u6210\u90FD\u7F8E\u98DF\u611F\u609F", meta: "\u5403\u8D27\u963F\u54F2 \xB7 \u7F8E\u98DF \xB7 \u6536\u85CF 98", img: IMG.chengduFood, to: "/guides/chengdu-food" },
  { id: "g-family", kind: "\u653B\u7565", name: "\u5E26\u7238\u5988\u901B\u897F\u6E56\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5", meta: "\u963F\u5C9A \xB7 \u534A\u65E5 \xB7 \u6536\u85CF 860", img: IMG.westLake, to: "/guides/xihu-family" },
  { id: "g-ancient", kind: "\u653B\u7565", name: "\u53E4\u57CE\u6F2B\u6B65\u611F\u609F", meta: "\u5988\u5988\u53BB\u54EA\u513F \xB7 \u591C\u6E38 \xB7 \u6536\u85CF 77", img: IMG.hefang, to: "/guides/ancient-walk" }
];
var MY_GUIDES = [
  {
    id: "mine-1",
    title: "\u676D\u5DDE\u4E09\u65E5\uFF1A\u628A\u897F\u6E56\u7684\u6162\uFF0C\u8D70\u6210\u4E00\u6761\u7EBF",
    status: "\u5DF2\u53D1\u5E03",
    meta: "12\u67087\u65E5 \u53D1\u5E03 \xB7 \u676D\u5DDE \xB7 3 \u5929",
    stats: "\u6D4F\u89C8 326 \xB7 \u6536\u85CF 48 \xB7 \u8BC4\u8BBA 12",
    img: IMG.westLake
  },
  {
    id: "mine-2",
    title: "\u897F\u6E56\u8FB9\u7684 5 \u4E2A\u6E05\u6668\u673A\u4F4D",
    status: "\u8349\u7A3F",
    meta: "\u6700\u540E\u7F16\u8F91 12\u67086\u65E5",
    stats: "",
    img: IMG.westLake
  }
];

// ../web/src/data/chengdu.ts
var CD = {
  dujiangyan: "/img/p_34719842.jpg",
  nanqiao: "/img/chengdu-food.jpg",
  guanxian: "/img/hefang.jpg",
  blueTears: "/img/blue-tears.jpg",
  renmin: "/img/hefang-a.jpg",
  kuanzhai: "/img/kuanzhai.jpg",
  kuixinglou: "/img/hefang-food.jpg",
  wuhou: "/img/lingyin-hall.jpg",
  jinli: "/img/hefang-b.jpg",
  jinjiang: "/img/qiantang.jpg",
  panda: "/img/xixi.jpg",
  chunxi: "/img/hefang-craft.jpg",
  taikoo: "/img/p_36064195.jpg",
  craft: "/img/hefang-craft.jpg",
  tea: "/img/longjing.jpg"
};
var DAYS_BASE2 = [
  {
    n: 1,
    label: "\u7B2C 1 \u5929",
    date: "12\u67085\u65E5",
    area: "\u90FD\u6C5F\u5830 \xB7 \u84DD\u773C\u6CEA",
    summary: "\u4ECE\u4E24\u5343\u5E74\u7684\u6C34\uFF0C\u8D70\u5230\u591C\u91CC\u90A3\u6761\u84DD\u8272\u7684\u6CB3",
    route: "\u90FD\u6C5F\u5830\u666F\u533A \u2192 \u5357\u6865\u5348\u9910 \u2192 \u704C\u53BF\u53E4\u57CE \u2192 \u84DD\u773C\u6CEA\u591C\u666F",
    duration: "\u5168\u5929 + \u591C\u6E38",
    spots: [
      { id: "dujiangyan", time: "09:00", name: "\u90FD\u6C5F\u5830\u666F\u533A", desc: "\u9C7C\u5634 \xB7 \u98DE\u6C99\u5830 \xB7 \u5B9D\u74F6\u53E3", img: CD.dujiangyan, meta: "\u5EFA\u8BAE 2.5 \u5C0F\u65F6" },
      { id: "nanqiao", time: "12:00", name: "\u5357\u6865\u8001\u53F7\u5348\u9910", desc: "\u5DDD\u83DC\u5C0F\u9986 \xB7 \u63A8\u8350\u5C1D\u8BD5\u592B\u59BB\u80BA\u7247", img: CD.nanqiao, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "guanxian", time: "14:00", name: "\u704C\u53BF\u53E4\u57CE", desc: "\u53E4\u8857\u4E0E\u5ECA\u6865 \xB7 \u6E38\u73A9\u7EA6 2 \u5C0F\u65F6", img: CD.guanxian, meta: "2 \u5C0F\u65F6" },
      { id: "blue-tears", time: "19:00", name: "\u84DD\u773C\u6CEA\u591C\u666F", desc: "\u5CB7\u6C5F\u591C\u8272 \xB7 \u706F\u5149\u6CBF\u7740\u6CB3\u5CB8\u4EAE\u8D77", img: CD.blueTears, meta: "\u591C\u95F4" }
    ]
  },
  {
    n: 2,
    label: "\u7B2C 2 \u5929",
    date: "12\u67086\u65E5",
    area: "\u5BBD\u7A84\u5DF7\u5B50 \xB7 \u5E02\u4E95",
    summary: "\u4E00\u676F\u76D6\u7897\u8336\uFF0C\u628A\u6210\u90FD\u7684\u6162\u5750\u51FA\u6765",
    route: "\u4EBA\u6C11\u516C\u56ED \u2192 \u5BBD\u7A84\u5DF7\u5B50 \u2192 \u594E\u661F\u697C\u8857",
    duration: "\u5168\u5929",
    spots: [
      { id: "renmin", time: "09:30", name: "\u4EBA\u6C11\u516C\u56ED\u8336\u9986", desc: "\u9E64\u9E23\u8336\u793E \xB7 \u76D6\u7897\u8336\u4E0E\u91C7\u8033", img: CD.renmin, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "kuanzhai", time: "13:00", name: "\u5BBD\u7A84\u5DF7\u5B50", desc: "\u8001\u9662\u843D \xB7 \u4E95\u5DF7\u5B50\u4E0E\u5BBD\u5F84", img: CD.kuanzhai, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "kuixinglou", time: "17:00", name: "\u594E\u661F\u697C\u8857\u5C0F\u5403", desc: "\u4E32\u4E32\u4E0E\u5192\u6912\u706B\u8FA3 \xB7 \u8FB9\u8D70\u8FB9\u5403", img: CD.kuixinglou, meta: "1.5 \u5C0F\u65F6" }
    ]
  },
  {
    n: 3,
    label: "\u7B2C 3 \u5929",
    date: "12\u67087\u65E5",
    area: "\u6B66\u4FAF\u7960 \xB7 \u9526\u91CC",
    summary: "\u4E09\u56FD\u4E0E\u70DF\u706B\u6C14\uFF0C\u53EA\u9694\u4E00\u5835\u7EA2\u5899",
    route: "\u6B66\u4FAF\u7960 \u2192 \u9526\u91CC \u2192 \u591C\u6E38\u9526\u6C5F",
    duration: "\u5168\u5929 + \u591C\u6E38",
    spots: [
      { id: "wuhou", time: "09:30", name: "\u6B66\u4FAF\u7960", desc: "\u7EA2\u5899\u7AF9\u5F71 \xB7 \u4E09\u56FD\u9057\u8FF9", img: CD.wuhou, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "jinli", time: "13:00", name: "\u9526\u91CC\u53E4\u8857", desc: "\u5DDD\u5267\u4E0E\u5C0F\u5403 \xB7 \u4E0B\u5348\u901B\u5230\u508D\u665A", img: CD.jinli, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "jinjiang", time: "19:00", name: "\u591C\u6E38\u9526\u6C5F", desc: "\u5408\u6C5F\u4EAD\u4E0A\u8239 \xB7 \u4E24\u5CB8\u706F\u5149", img: CD.jinjiang, meta: "1.5 \u5C0F\u65F6" }
    ]
  },
  {
    n: 4,
    label: "\u7B2C 4 \u5929",
    date: "12\u67088\u65E5",
    area: "\u718A\u732B\u57FA\u5730 \xB7 \u6625\u7199\u8DEF",
    summary: "\u4E0A\u5348\u770B\u718A\u732B\uFF0C\u4E0B\u5348\u56DE\u5230\u57CE\u5E02\u7684\u70ED\u95F9\u91CC",
    route: "\u718A\u732B\u57FA\u5730 \u2192 \u6625\u7199\u8DEF \u2192 \u592A\u53E4\u91CC",
    duration: "\u5168\u5929",
    spots: [
      { id: "panda", time: "09:00", name: "\u718A\u732B\u57FA\u5730", desc: "\u6708\u4EAE\u4EA7\u623F \xB7 \u65E9\u4E0A\u6700\u6D3B\u8DC3", img: CD.panda, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "chunxi", time: "14:00", name: "\u6625\u7199\u8DEF", desc: "\u8001\u724C\u5546\u5708 \xB7 \u722C\u5899\u718A\u732B\u6253\u5361", img: CD.chunxi, meta: "2 \u5C0F\u65F6" },
      { id: "taikoo", time: "17:00", name: "\u592A\u53E4\u91CC", desc: "\u9662\u843D\u4E0E\u5FEB\u95EA\u5E97 \xB7 \u508D\u665A\u706F\u5149", img: CD.taikoo, meta: "\u508D\u665A" }
    ]
  }
];
var WALK_FIRST_DAY = {
  ...DAYS_BASE2[0],
  summary: "\u90FD\u6C5F\u5830\u77ED\u7EBF \xB7 \u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u51CF\u5C11\u6B65\u884C",
  route: "\u90FD\u6C5F\u5830\u666F\u533A \u2192 \u5357\u6865\u5348\u9910 \u2192 \u704C\u53BF\u53E4\u57CE \u2192 \u84DD\u773C\u6CEA\u591C\u666F",
  spots: [
    { id: "dujiangyan", time: "10:00", name: "\u90FD\u6C5F\u5830\u666F\u533A", desc: "\u9C7C\u5634 \xB7 \u98DE\u6C99\u5830 \xB7 \u5B9D\u74F6\u53E3", img: CD.dujiangyan, meta: "\u6B65\u884C\u7EA6 800 \u7C73" },
    { id: "nanqiao", time: "12:30", name: "\u5357\u6865\u8001\u53F7\u5348\u9910", desc: "\u5DDD\u83DC\u5C0F\u9986 \xB7 \u63A8\u8350\u5C1D\u8BD5\u592B\u59BB\u80BA\u7247", img: CD.nanqiao, meta: "\u65F6\u95F4\u4E0D\u53D8" },
    { id: "guanxian", time: "14:30", name: "\u704C\u53BF\u53E4\u57CE", desc: "\u53E4\u8857\u4E0E\u5ECA\u6865 \xB7 \u51CF\u5C11\u9014\u4E2D\u5F92\u6B65", img: CD.guanxian, meta: "2 \u5C0F\u65F6" },
    { id: "blue-tears", time: "17:30", name: "\u84DD\u773C\u6CEA\u591C\u666F", desc: "\u5CB7\u6C5F\u591C\u8272 \xB7 \u706F\u5149\u6CBF\u7740\u6CB3\u5CB8\u4EAE\u8D77", img: CD.blueTears, meta: "\u591C\u95F4" }
  ]
};
var HOTELS = {
  \u8212\u9002\u578B: { name: "\u6625\u7199\u8DEF\u592A\u53E4\u91CC\u9152\u5E97", desc: "\u5E02\u4E2D\u5FC3 \xB7 \u8D70\u5230\u592A\u53E4\u91CC 8 \u5206\u949F", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5660/\u665A" },
  \u7ECF\u6D4E\u578B: { name: "\u5BBD\u7A84\u5DF7\u5B50\u5FEB\u6377\u9152\u5E97", desc: "\u5730\u94C1 4 \u53F7\u7EBF\u53E3 \xB7 \u5E72\u51C0\u591F\u7528", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5300/\u665A" },
  \u6C11\u5BBF: { name: "\u9526\u6C5F\u8FB9 \xB7 \u9662\u5B50\u6C11\u5BBF", desc: "\u8001\u6210\u90FD\u9662\u843D \xB7 \u6CB3\u8FB9\u6709\u8336\u9986", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5450/\u665A" }
};
var HOTEL_SWAPPED = {
  name: "\u9526\u6C5F\u8FB9\u9152\u5E97",
  desc: "\u6CB3\u7554 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u623F",
  meta: "\u542B\u65E9\u9910 \xB7 \u5DF2\u6309\u504F\u597D\u6362\u8FC7"
};
var KIND_TEXT = {
  walk: "\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5C11\u8D70\u7EA6 1.2 \u516C\u91CC",
  relax: "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u9526\u6C5F\u8FB9\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var PLAN_NOTE = {
  walk: "\u90FD\u6C5F\u5830\u77ED\u7EBF\u5C11\u8D70\u7EA6 1.7 \u516C\u91CC \xB7 \u5348\u9910\u4E0D\u53D8",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u4ECE\u5348\u9910\u5F00\u59CB\uFF0C\u90FD\u6C5F\u5830\u632A\u5230\u4E0B\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u9526\u6C5F\u8FB9\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var ROUTE_NOTE = {
  short: "\u90FD\u6C5F\u5830\u77ED\u7EBF \xB7 \u5C11\u8D70\u7EA6 1.7 \u516C\u91CC \xB7 \u666F\u70B9\u63A5\u9A73",
  tea: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  morning: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  idle: "\u8DEF\u7EBF\u4E3A\u5927\u81F4\u793A\u610F \xB7 \u70B9\u51FB\u7AD9\u70B9\u53EF\u67E5\u770B\u5F53\u5929\u5B89\u6392",
  walk: "\u90FD\u6C5F\u5830\u77ED\u7EBF \xB7 \u5C11\u8D70\u7EA6 1.7 \u516C\u91CC \xB7 \u666F\u70B9\u63A5\u9A73",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6 1 \u5C0F\u65F6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u5230\u9526\u6C5F\u8FB9 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E86\u4E00\u4E2A\u70B9"
};
var plan = (id, title, lines, effect, cta, summary, kind, tag) => ({ id, tag, title, lines, effect, cta, summary, kind });
var CHAT_OPTIONS = {
  time: {
    intent: "\u6211\u60F3\u628A\u660E\u5929\u7684\u884C\u7A0B\u6539\u665A\u4E00\u70B9\u51FA\u53D1",
    reason: "\u6628\u5929\u592A\u7D2F\u4E86",
    ask: "\u597D\u7684\uFF0C\u60F3\u5148\u4E86\u89E3\u4E00\u4E0B\uFF1A\u662F\u56E0\u4E3A\u6628\u5929\u8D70\u5F97\u592A\u591A\uFF0C\u8FD8\u662F\u60F3\u591A\u7761\u4E00\u4F1A\u513F\uFF1F\u4E5F\u53EF\u4EE5\u544A\u8BC9\u6211\u5176\u4ED6\u539F\u56E0\u3002",
    chips: ["\u6628\u5929\u592A\u7D2F\u4E86", "\u60F3\u653E\u677E", "\u4E34\u65F6\u6709\u4E8B"],
    reply: "\u77E5\u9053\u4E86\uFF0C\u6628\u5929\u8D70\u5F97\u786E\u5B9E\u591A\u3002\u660E\u5929\u7684\u90FD\u6C5F\u5830\u6309\u4F60\u7684\u4F53\u529B\u6539\u6210\u77ED\u7EBF\uFF0C\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5357\u6865\u5348\u9910\u548C\u591C\u666F\u65F6\u95F4\u90FD\u4FDD\u6301\u4E0D\u53D8\u3002",
    plans: [
      plan("A", "\u65B9\u6848 A \xB7 \u90FD\u6C5F\u5830\u77ED\u7EBF\uFF0B\u63A5\u9A73", ["\u90FD\u6C5F\u5830\u6B65\u884C 2.5 \u516C\u91CC \u2192 \u7EA6 800 \u7C73", "\u5357\u6865\u5348\u9910 12:30 \u4E0D\u53D8 \xB7 \u666F\u70B9\u4E4B\u95F4\u6253\u8F66\u63A5\u9A73", "\u704C\u53BF\u53E4\u57CE\u4FDD\u7559\uFF0C\u51CF\u5C11\u9014\u4E2D\u5F92\u6B65"], "\u5F71\u54CD\uFF1A\u5C11\u8D70\u7EA6 1.7 \u516C\u91CC\uFF0C\u5348\u9910\u4E0E\u8FD4\u7A0B\u65F6\u95F4\u4E0D\u53D8", "\u786E\u8BA4\u5C11\u8D70\u8DEF\u65B9\u6848", "\u90FD\u6C5F\u5830\u77ED\u7EBF\u5C11\u8D70\u7EA6 1.7 \u516C\u91CC \xB7 \u5348\u9910\u4E0D\u53D8", "walk", "\u63A8\u8350"),
      plan("B", "\u65B9\u6848 B \xB7 \u7F29\u51CF\u4E00\u4E2A\u666F\u70B9", ["\u4FDD\u7559\u5348\u9910\u548C\u84DD\u773C\u6CEA\u591C\u666F\uFF0C\u6539\u4E3A\u8336\u9986\u4F11\u606F 1 \u5C0F\u65F6", "\u704C\u53BF\u53E4\u57CE\u53D6\u6D88\uFF0C\u4E0B\u5348\u66F4\u5BBD\u677E"], "\u5F71\u54CD\uFF1A\u5C11\u53BB 1 \u4E2A\u666F\u70B9\uFF0C\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F", "\u786E\u8BA4\u7F29\u51CF\u666F\u70B9", "\u5C11\u53BB\u300C\u704C\u53BF\u53E4\u57CE\u300D \xB7 \u4E0B\u5348\u7559\u51FA\u5B8C\u6574\u4F11\u606F\u65F6\u95F4", "cut")
    ]
  },
  relax: {
    intent: "\u4ECA\u5929\u60F3\u653E\u677E\u4E00\u70B9\uFF0C\u4E0D\u60F3\u8D76\u666F\u70B9",
    reason: "\u60F3\u591A\u5750\u4E00\u4F1A\u513F",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u662F\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF0C\u8FD8\u662F\u60F3\u7559\u51FA\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u559D\u8336\uFF1F",
    chips: ["\u60F3\u5C11\u8D70\u8DEF", "\u60F3\u559D\u8336\u4F11\u606F", "\u5E26\u8001\u4EBA\u6162\u4E00\u70B9"],
    reply: "\u597D\uFF0C\u4E0B\u5348\u7ED9\u4F60\u63D2 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u665A\u4E0A\u770B\u84DD\u773C\u6CEA\u7684\u65F6\u95F4\u5F80\u540E\u632A\u4E00\u70B9\uFF0C\u4E0D\u7528\u8D76\u3002",
    plans: [
      plan("A", "\u65B9\u6848 A \xB7 \u4E0B\u5348\u8336\u9986\u4F11\u606F", ["\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F", "\u540E\u9762\u5404\u7AD9\u6574\u4F53\u987A\u5EF6 1 \u5C0F\u65F6", "\u84DD\u773C\u6CEA\u591C\u666F\u4FDD\u7559"], "\u5F71\u54CD\uFF1A\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F\uFF0C\u6700\u540E\u4E00\u7AD9\u987A\u5EF6", "\u786E\u8BA4\u653E\u677E\u65B9\u6848", "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u6574\u4F53\u987A\u5EF6", "relax", "\u63A8\u8350")
    ]
  },
  busy: {
    intent: "\u660E\u5929\u4E0A\u5348\u4E34\u65F6\u6709\u4E8B\uFF0C\u6CA1\u529E\u6CD5\u6309\u539F\u8BA1\u5212\u51FA\u53D1",
    reason: "\u4E0A\u5348\u6709\u4E8B",
    ask: "\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u5E72\u8106\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    chips: ["\u5FD9\u5230\u4E2D\u5348", "\u5FD9\u5230\u4E0B\u5348", "\u53EA\u662F\u665A\u4E00\u70B9"],
    reply: "\u660E\u767D\uFF0C\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\uFF0C\u665A\u4E0A\u90A3\u573A\u591C\u666F\u8FD8\u7559\u7740\u3002",
    plans: [
      plan("A", "\u65B9\u6848 A \xB7 \u4E0A\u5348\u7559\u7A7A", ["\u4E0A\u5348\u4E0D\u6392\u666F\u70B9\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348", "\u540E\u9762\u5404\u7AD9\u987A\u5EF6 2 \u5C0F\u65F6", "\u591C\u6E38\u7167\u65E7\u4F46\u65F6\u95F4\u540E\u79FB"], "\u5F71\u54CD\uFF1A\u4E0A\u5348\u7A7A\u51FA\u6765\uFF0C\u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "\u786E\u8BA4\u4E0A\u5348\u7559\u7A7A", "\u4E0A\u5348\u7559\u7A7A \xB7 \u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "busy", "\u63A8\u8350")
    ]
  },
  hotel: {
    intent: "\u4ECA\u665A\u60F3\u6362\u4E2A\u5730\u65B9\u4F4F\uFF0C\u6700\u597D\u79BB\u9526\u6C5F\u8FD1\u4E00\u70B9",
    reason: "\u60F3\u4F4F\u5F97\u5B89\u9759\u4E9B",
    ask: "\u60F3\u4F4F\u9526\u6C5F\u8FB9\u770B\u591C\u666F\uFF0C\u8FD8\u662F\u66F4\u60F3\u6328\u7740\u6625\u7199\u8DEF\u65B9\u4FBF\u901B\uFF1F",
    chips: ["\u9526\u6C5F\u8FB9", "\u6625\u7199\u8DEF\u9644\u8FD1", "\u5B89\u9759\u7684\u9662\u5B50"],
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u9526\u6C5F\u8FB9\u7684\u9152\u5E97\uFF0C\u5F53\u5929\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\uFF0C\u65E9\u4E0A\u4E5F\u4E0D\u7528\u6253\u8F66\u3002",
    plans: [
      plan("A", "\u6362\u4F4F\u5BBF \xB7 \u6362\u5230\u9526\u6C5F\u8FB9", ["\u6BCF\u665A\u4F4F\u9526\u6C5F\u8FB9 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u9152\u5E97", "\u65E9\u4E0A\u51FA\u53D1\u5C11\u6253\u8F66 15 \u5206\u949F", "\u623F\u5DEE\u7EA6 +120 \u5143/\u665A"], "\u5F71\u54CD\uFF1A\u5269\u4E0B\u51E0\u665A\u540C\u4E00\u5BB6\uFF0C\u884C\u674E\u4E0D\u7528\u642C", "\u786E\u8BA4\u6362\u9152\u5E97", "\u4F4F\u5BBF\u6362\u6210\u9526\u6C5F\u8FB9\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F", "hotel", "\u63A8\u8350")
    ]
  }
};
var CHAT_BEFORE = {
  time: {
    ...CHAT_OPTIONS.time,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u884C\u7A0B\u63A8\u8FDF\u4E00\u70B9\u51FA\u53D1",
    ask: "\u597D\u7684\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u5B89\u6392\u53EF\u4EE5\u8C03\u3002\u662F\u60F3\u665A\u4E00\u70B9\u51FA\u95E8\uFF0C\u8FD8\u662F\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF1F",
    reply: "\u77E5\u9053\u4E86\u3002\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u90FD\u6C5F\u5830\u6539\u6210\u77ED\u7EBF\uFF0C\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5357\u6865\u5348\u9910\u548C\u84DD\u773C\u6CEA\u591C\u666F\u7684\u65F6\u95F4\u90FD\u4E0D\u53D8\u3002"
  },
  relax: {
    ...CHAT_OPTIONS.relax,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u8282\u594F\u653E\u6162\u4E00\u70B9",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF0C\u8FD8\u662F\u60F3\u7559\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u559D\u8336\uFF1F",
    reply: "\u597D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0B\u5348\u63D2 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u4E0D\u7528\u8D76\u3002"
  },
  busy: {
    ...CHAT_OPTIONS.busy,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u4E0A\u5348\u7559\u7A7A",
    ask: "\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    reply: "\u660E\u767D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\u3002"
  },
  hotel: {
    ...CHAT_OPTIONS.hotel,
    intent: "\u6211\u60F3\u6362\u4E00\u5BB6\u9152\u5E97\u4F4F",
    ask: "\u597D\u7684\uFF0C\u4F4F\u5BBF\u53EF\u4EE5\u6362\u3002\u60F3\u4F4F\u9526\u6C5F\u8FB9\uFF0C\u8FD8\u662F\u66F4\u5B89\u9759\u4E00\u70B9\u7684\u5730\u65B9\uFF1F",
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u9526\u6C5F\u8FB9\u7684\u9152\u5E97\uFF0C\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\u3002"
  }
};
var GUIDES2 = [
  {
    id: "chengdu-4d",
    title: "\u6210\u90FD4\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565",
    cardTitle: "\u6210\u90FD4\u65E5\u6162\u6E38\u8DEF\u7EBF",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u6210\u90FD\u65C5\u884C \xB7 \u6162\u6E38\u4E0E\u7F8E\u98DF",
    city: "\u6210\u90FD",
    caption: "\u4ECE\u4E00\u7897\u76D6\u7897\u8336\u5F00\u59CB\uFF0C\u628A\u6210\u90FD\u7684\u6162\u8D70\u6210\u4E00\u6761\u7EBF",
    routeNote: "4 \u5929 \xB7 \u4EB2\u5B50\u53CB\u597D \xB7 \u60A0\u95F2\u6B65\u884C",
    img: CD.blueTears,
    likes: 1280,
    comments: 96,
    routes: [
      { tag: "01", title: "\u90FD\u6C5F\u5830 \xB7 \u84DD\u773C\u6CEA", desc: "\u4ECE\u9C7C\u5634\u8D70\u5230\u5357\u6865\uFF0C\u591C\u8272\u7559\u5728\u5CB7\u6C5F\u8FB9" },
      { tag: "02", title: "\u4EBA\u6C11\u516C\u56ED \xB7 \u5BBD\u7A84\u5DF7\u5B50", desc: "\u76D6\u7897\u8336\u3001\u91C7\u8033\u3001\u8001\u9662\u843D\u4E0E\u4E32\u4E32" },
      { tag: "03", title: "\u6B66\u4FAF\u7960 \xB7 \u9526\u91CC", desc: "\u7EA2\u5899\u7AF9\u5F71\uFF0C\u5165\u591C\u53BB\u9526\u6C5F\u5750\u8239" },
      { tag: "04", title: "\u718A\u732B\u57FA\u5730 \xB7 \u6625\u7199\u8DEF", desc: "\u65E9\u4E0A\u770B\u718A\u732B\uFF0C\u4E0B\u5348\u56DE\u5230\u70ED\u95F9\u91CC" }
    ],
    intro: "\u6210\u90FD\u4E0D\u9002\u5408\u8D76\u3002\u56DB\u5929\u91CC\u53EA\u5B89\u6392\u4E00\u6761\u4E3B\u7EBF\uFF1A\u4E0A\u5348\u770B\u4E00\u5904\uFF0C\u4E0B\u5348\u5750\u4E00\u4F1A\u513F\uFF0C\u665A\u4E0A\u7559\u7ED9\u591C\u666F\u548C\u5C0F\u5403\u3002\u5E26\u8001\u4EBA\u6216\u5B69\u5B50\u4E5F\u80FD\u7167\u7740\u8D70\u3002",
    body: "\u7B2C\u4E00\u5929\u5148\u53BB\u90FD\u6C5F\u5830\uFF0C\u9C7C\u5634\u3001\u98DE\u6C99\u5830\u3001\u5B9D\u74F6\u53E3\u987A\u7740\u8D70\uFF0C\u4E2D\u5348\u5728\u5357\u6865\u9644\u8FD1\u5403\u5DDD\u83DC\uFF0C\u4E0B\u5348\u901B\u704C\u53BF\u53E4\u57CE\uFF0C\u5929\u9ED1\u540E\u53BB\u5CB7\u6C5F\u8FB9\u770B\u84DD\u773C\u6CEA\u3002\u7B2C\u4E8C\u5929\u628A\u8282\u594F\u653E\u6162\uFF0C\u4EBA\u6C11\u516C\u56ED\u7684\u76D6\u7897\u8336\u80FD\u5750\u4E00\u4E0A\u5348\uFF0C\u5BBD\u7A84\u5DF7\u5B50\u6311\u4E95\u5DF7\u5B50\u90A3\u4E00\u6BB5\u4EBA\u5C11\uFF0C\u508D\u665A\u5230\u594E\u661F\u697C\u8857\u5403\u4E32\u4E32\u3002\u7B2C\u4E09\u5929\u6B66\u4FAF\u7960\u7684\u7EA2\u5899\u7AF9\u5F71\u6700\u51FA\u7247\uFF0C\u51FA\u95E8\u5C31\u662F\u9526\u91CC\uFF0C\u665A\u4E0A\u5230\u5408\u6C5F\u4EAD\u5750\u591C\u6E38\u9526\u6C5F\u7684\u8239\u3002\u6700\u540E\u4E00\u5929\u65E9\u70B9\u53BB\u718A\u732B\u57FA\u5730\uFF0C\u6708\u4EAE\u4EA7\u623F\u4E0A\u5348\u6700\u6D3B\u8DC3\uFF0C\u4E0B\u5348\u56DE\u6625\u7199\u8DEF\u548C\u592A\u53E4\u91CC\u6536\u5C3E\u3002\u56DB\u5929\u90FD\u4F4F\u540C\u4E00\u5BB6\uFF0C\u884C\u674E\u4E0D\u7528\u642C\u3002"
  },
  {
    id: "dujiangyan-classic",
    title: "\u9C7C\u5634\u5230\u5B9D\u74F6\u53E3\uFF1A2 \u5C0F\u65F6\u987A\u6C34\u8D70\u6CD5",
    author: "\u963F\u6C34",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u6C34\u5229",
    city: "\u6210\u90FD",
    caption: "\u987A\u7740\u5185\u6C5F\u8D70\uFF0C\u4E24\u5343\u5E74\u90A3\u5957\u6C34\u5229\u5C31\u8BB2\u6E05\u4E86",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C 2.4 \u516C\u91CC \xB7 \u987A\u6C34\u800C\u4E0B",
    img: CD.dujiangyan,
    likes: 1100,
    comments: 3,
    intro: "\u4ECE\u79BB\u5806\u516C\u56ED\u8FDB\uFF0C\u9C7C\u5634\u3001\u98DE\u6C99\u5830\u3001\u5B9D\u74F6\u53E3\u6309\u6C34\u6D41\u65B9\u5411\u4E00\u8DEF\u8D70\uFF0C\u6700\u540E\u8FC7\u5B89\u6F9C\u7D22\u6865\u770B\u6C5F\u9762\u3002",
    body: "\u65E9\u4E0A\u516B\u70B9\u534A\u524D\u8FDB\u56ED\u4EBA\u6700\u5C11\u3002\u9C7C\u5634\u5206\u6C34\u5824\u505C\u7559\u4E45\u4E00\u70B9\uFF0C\u770B\u5CB7\u6C5F\u600E\u4E48\u88AB\u4E00\u5206\u4E3A\u4E8C\uFF1B\u518D\u987A\u5185\u6C5F\u8D70\u5230\u98DE\u6C99\u5830\u548C\u5B9D\u74F6\u53E3\uFF0C\u8FD9\u5957\u4E24\u5343\u591A\u5E74\u524D\u7684\u914D\u5408\u5C31\u660E\u767D\u4E86\u3002\u5B89\u6F9C\u7D22\u6865\u98CE\u5927\uFF0C\u6865\u4E0A\u56DE\u671B\u79BB\u5806\u662F\u6700\u597D\u7684\u673A\u4F4D\u3002",
    routes: [
      { tag: "01", title: "\u9C7C\u5634\u5206\u6C34\u5824", desc: "\u5148\u770B\u5CB7\u6C5F\u600E\u4E48\u88AB\u5206\u5F00\uFF0C\u7EA6 45 \u5206\u949F" },
      { tag: "02", title: "\u98DE\u6C99\u5830 \xB7 \u5B9D\u74F6\u53E3", desc: "\u987A\u5185\u6C5F\u8D70\uFF0C\u8BB2\u5F97\u6E05\u6392\u6C99\u4E0E\u5F15\u6C34" },
      { tag: "03", title: "\u5B89\u6F9C\u7D22\u6865", desc: "\u8FC7\u6865\u770B\u6C5F\u9762\uFF0C\u98CE\u5927\u4F46\u503C\u5F97" }
    ]
  },
  {
    id: "dujiangyan-family",
    title: "\u5E26\u7238\u5988\u901B\u90FD\u6C5F\u5830\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
    author: "\u963F\u5C9A",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u4EB2\u5B50",
    city: "\u6210\u90FD",
    caption: "\u5750\u4E00\u6BB5\u7535\u74F6\u8F66\uFF0C\u5C11\u8D70\u7EA6 1.6 \u516C\u91CC",
    routeNote: "\u534A\u65E5 \xB7 \u63A5\u9A73\u4E3A\u4E3B \xB7 \u9002\u5408\u5E26\u8001\u4EBA",
    img: CD.tea,
    likes: 780,
    comments: 3,
    intro: "\u666F\u533A\u91CC\u80FD\u5750\u7535\u74F6\u8F66\uFF0C\u4ECE\u79BB\u5806\u516C\u56ED\u76F4\u63A5\u5230\u5B9D\u74F6\u53E3\uFF0C\u518D\u63A5\u5357\u6865\u5348\u9910\u548C\u704C\u53BF\u53E4\u57CE\u4E00\u6761\u8857\u3002",
    body: "\u5E26\u7238\u5988\u522B\u786C\u8D70\u5168\u7A0B\u3002\u8FDB\u95E8\u5148\u5750\u7535\u74F6\u8F66\u5230\u5B9D\u74F6\u53E3\uFF0C\u7701\u4E0B\u6700\u6652\u7684\u90A3\u6BB5\u8DEF\uFF1B\u5341\u4E00\u70B9\u524D\u5230\u5357\u6865\u6865\u5934\uFF0C\u5DDD\u83DC\u9986\u7A97\u8FB9\u8FD8\u6709\u4F4D\u5B50\uFF1B\u4E0B\u5348\u704C\u53BF\u53E4\u57CE\u53EA\u8D70\u5357\u8857\u90A3\u4E00\u6761\u77F3\u677F\u8DEF\uFF0C\u901B\u5230\u5ECA\u6865\u5C31\u6298\u8FD4\uFF0C\u8DEF\u9762\u5E73\u6574\u4E0D\u7D2F\u811A\u3002",
    routes: [
      { tag: "01", title: "\u79BB\u5806\u516C\u56ED \u2192 \u5B9D\u74F6\u53E3\uFF08\u63A5\u9A73\uFF09", desc: "\u5C11\u8D70\u7EA6 1.6 \u516C\u91CC\uFF0C\u666F\u533A\u7535\u74F6\u8F66" },
      { tag: "02", title: "\u5357\u6865 \xB7 \u5348\u9910", desc: "\u6865\u5934\u5DDD\u83DC\u9986\uFF0C11 \u70B9\u524D\u5230\u80FD\u5750\u7A97\u8FB9" },
      { tag: "03", title: "\u704C\u53BF\u53E4\u57CE \xB7 \u53EA\u8D70\u4E00\u6761\u8857", desc: "\u77F3\u677F\u8DEF\u5E73\u6574\uFF0C\u901B\u5230\u5ECA\u6865\u6298\u8FD4" }
    ]
  },
  {
    id: "dujiangyan-night",
    title: "\u84DD\u773C\u6CEA\u591C\u666F\uFF1A\u4ECE\u5357\u6865\u8D70\u5230\u5CB7\u6C5F\u8FB9",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u591C\u6E38",
    city: "\u6210\u90FD",
    caption: "\u706F\u5148\u4EAE\u8D77\u6765\uFF0C\u84DD\u8272\u843D\u5728\u6C34\u9762\u4E0A",
    routeNote: "\u591C\u6E38 \xB7 \u7EA6 2.5 \u5C0F\u65F6 \xB7 \u5929\u5168\u9ED1\u540E\u6700\u597D\u770B",
    img: CD.blueTears,
    likes: 2e3,
    comments: 3,
    intro: "\u5357\u6865\u7684\u706F\u5148\u4EAE\uFF0C\u6CBF\u5CB7\u6C5F\u6B65\u9053\u5F80\u4E0B\u8D70\uFF0C\u84DD\u8272\u706F\u5149\u5728\u6C34\u9762\u4E0A\u94FA\u5F00\uFF0C\u56DE\u6765\u8DEF\u4E0A\u5403\u4E00\u7897\u751C\u6C34\u9762\u3002",
    body: "\u522B\u592A\u65E9\u53BB\uFF0C\u5929\u5168\u9ED1\u4E86\u84DD\u773C\u6CEA\u624D\u663E\u51FA\u6765\u3002\u5148\u5728\u5357\u6865\u5ECA\u6865\u4E0A\u62CD\u4E00\u5F20\u5168\u666F\uFF0C\u518D\u6CBF\u6CB3\u8FB9\u6B65\u9053\u5F80\u4E0B\u8D70\u4E8C\u5341\u5206\u949F\uFF0C\u4EBA\u8D8A\u8D70\u8D8A\u5C11\uFF0C\u6C34\u9762\u90A3\u5C42\u84DD\u53CD\u800C\u66F4\u6E05\u695A\u3002\u56DE\u704C\u53BF\u53E4\u57CE\u591C\u5E02\u5403\u7897\u751C\u6C34\u9762\u6536\u5C3E\uFF0C\u4E5D\u70B9\u524D\u6253\u8F66\u56DE\u5E02\u533A\u90FD\u597D\u53EB\u3002",
    routes: [
      { tag: "01", title: "\u5357\u6865\u5ECA\u6865", desc: "\u706F\u5148\u4EAE\u8D77\u6765\uFF0C\u6865\u4E0A\u662F\u6700\u597D\u673A\u4F4D" },
      { tag: "02", title: "\u5CB7\u6C5F\u8FB9\u6B65\u9053", desc: "\u6CBF\u6CB3\u5F80\u4E0B\u8D70\uFF0C\u84DD\u8272\u706F\u5149\u5728\u6C34\u9762\u4E0A" },
      { tag: "03", title: "\u704C\u53BF\u53E4\u57CE\u591C\u5E02", desc: "\u56DE\u6765\u8DEF\u4E0A\u5403\u4E00\u7897\u751C\u6C34\u9762" }
    ]
  },
  {
    id: "kuanzhai-slow",
    title: "\u4ECE\u4E95\u5DF7\u5B50\u5F00\u59CB\uFF1A2 \u5C0F\u65F6\u907F\u5F00\u4EBA\u6F6E",
    author: "\u9648\u4E00\u7897",
    meta: "\u6210\u90FD \xB7 \u5BBD\u7A84\u5DF7\u5B50 \xB7 \u6162\u8D70",
    city: "\u6210\u90FD",
    caption: "\u4ECE\u8FD9\u5934\u8FDB\uFF0C\u4EBA\u6BD4\u5BBD\u5DF7\u5B50\u5C11\u4E00\u534A",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5C11 \xB7 \u9002\u5408\u4E0A\u5348",
    img: CD.kuanzhai,
    likes: 940,
    comments: 3,
    intro: "\u53CD\u7740\u8D70\uFF1A\u4E95\u5DF7\u5B50\u8FDB\u3001\u5BBD\u5DF7\u5B50\u51FA\uFF0C\u5148\u7816\u5899\u518D\u8001\u9662\u843D\uFF0C\u6700\u540E\u5728\u7A84\u5DF7\u5B50\u5750\u4E0B\u559D\u76D6\u7897\u8336\u3002",
    body: "\u5927\u90E8\u5206\u4EBA\u4ECE\u5BBD\u5DF7\u5B50\u90A3\u5934\u6324\u8FDB\u6765\uFF0C\u6240\u4EE5\u4ECE\u4E95\u5DF7\u5B50\u8FDB\u51E0\u4E4E\u6CA1\u4EC0\u4E48\u4EBA\u3002\u7816\u5899\u90A3\u6BB5\u9002\u5408\u6162\u6162\u770B\uFF0C\u5BBD\u5F84\u4E0A\u6311\u5F00\u7740\u7684\u95E8\u8FDB\u53BB\u770B\u5929\u4E95\uFF0C\u6BD4\u5728\u8857\u4E0A\u62CD\u7167\u6709\u610F\u601D\u3002\u7A84\u5DF7\u5B50\u627E\u5BB6\u8336\u94FA\u5750\u534A\u5C0F\u65F6\uFF0C\u522B\u6025\u7740\u5F80\u5916\u8D70\u3002",
    routes: [
      { tag: "01", title: "\u4E95\u5DF7\u5B50 \xB7 \u7816\u5899", desc: "\u4ECE\u8FD9\u5934\u8FDB\uFF0C\u4EBA\u6BD4\u5BBD\u5DF7\u5B50\u5C11\u4E00\u534A" },
      { tag: "02", title: "\u5BBD\u5F84 \xB7 \u8001\u9662\u843D", desc: "\u6311\u5F00\u7740\u7684\u95E8\u8FDB\u53BB\u770B\u5929\u4E95" },
      { tag: "03", title: "\u7A84\u5DF7\u5B50 \xB7 \u76D6\u7897\u8336", desc: "\u5750\u4E0B\u6B47\u811A\uFF0C\u522B\u6025\u7740\u5F80\u5916\u8D70" }
    ]
  },
  {
    id: "kuanzhai-food",
    title: "\u559D\u8336\u52A0\u4E32\u4E32\uFF1A\u534A\u65E5\u5E02\u4E95\u7EBF",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u6210\u90FD \xB7 \u5BBD\u7A84\u5DF7\u5B50 \xB7 \u5E02\u4E95",
    city: "\u6210\u90FD",
    caption: "\u4E00\u76D6\u7897\u8336\u80FD\u5750\u4E00\u4E0A\u5348",
    routeNote: "\u534A\u65E5 \xB7 \u6162\u8D70 + \u5C0F\u5403 \xB7 \u5EFA\u8BAE\u508D\u665A\u6536\u5C3E",
    img: CD.kuixinglou,
    likes: 1500,
    comments: 3,
    intro: "\u4EBA\u6C11\u516C\u56ED\u9E64\u9E23\u8336\u793E\u5148\u5750\u4E00\u4E0A\u5348\uFF0C\u518D\u7A7F\u5BBD\u7A84\u5DF7\u5B50\uFF0C\u508D\u665A\u5230\u594E\u661F\u697C\u8857\u5403\u4E32\u4E32\u548C\u51B0\u7C89\u3002",
    body: "\u6210\u90FD\u7684\u4E0A\u5348\u8BE5\u6D6A\u8D39\u5728\u8336\u793E\u91CC\uFF0C\u9E64\u9E23\u7684\u76D6\u7897\u8336\u7EED\u6C34\u4E0D\u7528\u558A\uFF0C\u7AF9\u6905\u4E00\u5750\u5C31\u662F\u4E00\u4E0A\u5348\u3002\u4E0B\u5348\u4ECE\u4E95\u5DF7\u5B50\u8FDB\u5BBD\u7A84\u3001\u5BBD\u5DF7\u5B50\u51FA\uFF0C\u4E0D\u7528\u901B\u592A\u4E45\u3002\u508D\u665A\u8D70\u53BB\u594E\u661F\u697C\u8857\uFF0C\u4E32\u4E32\u90A3\u5BB6\u4E0D\u6392\u961F\uFF0C\u914D\u4E00\u7897\u51B0\u7C89\u521A\u597D\u3002",
    routes: [
      { tag: "01", title: "\u4EBA\u6C11\u516C\u56ED \xB7 \u9E64\u9E23\u8336\u793E", desc: "\u4E00\u76D6\u7897\u8336\u80FD\u5750\u4E00\u4E0A\u5348" },
      { tag: "02", title: "\u5BBD\u7A84\u5DF7\u5B50 \xB7 \u4E09\u6BB5\u6162\u8D70", desc: "\u4E95\u5DF7\u5B50\u8FDB\u3001\u5BBD\u5DF7\u5B50\u51FA" },
      { tag: "03", title: "\u594E\u661F\u697C\u8857 \xB7 \u5C0F\u5403", desc: "\u4E32\u4E32\u3001\u5192\u6912\u706B\u8FA3\u3001\u51B0\u7C89" }
    ]
  },
  {
    id: "kuanzhai-craft",
    title: "\u5DF7\u5B50\u91CC\u7684\u624B\u4F5C\u5C0F\u5E97\u6E05\u5355",
    author: "\u963F\u5C9A",
    meta: "\u6210\u90FD \xB7 \u5BBD\u7A84\u5DF7\u5B50 \xB7 \u624B\u4F5C",
    city: "\u6210\u90FD",
    caption: "\u770B\u7EE3\u5A18\u73B0\u573A\u8D70\u9488\uFF0C\u6BD4\u4E70\u4E1C\u897F\u6709\u610F\u601D",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u624B\u4F5C\u4E3A\u4E3B \xB7 \u6E05\u5355\u5F0F",
    img: CD.craft,
    likes: 620,
    comments: 3,
    intro: "\u4E09\u5BB6\u5C0F\u5E97\uFF1A\u8700\u7EE3\u94FA\u3001\u76AE\u5F71\u7AF9\u7F16\u3001\u9662\u5B50\u5496\u5561\uFF0C\u90FD\u5728\u5DF7\u5B50\u652F\u8DEF\u4E0A\uFF0C\u9002\u5408\u907F\u5F00\u4E3B\u8857\u7684\u4EBA\u6F6E\u3002",
    body: "\u8700\u7EE3\u5C0F\u94FA\u80FD\u770B\u7EE3\u5A18\u73B0\u573A\u8D70\u9488\uFF0C\u4E00\u56E2\u7EBF\u5206\u51FA\u5341\u51E0\u79CD\u989C\u8272\uFF1B\u9694\u58C1\u76AE\u5F71\u4E0E\u7AF9\u7F16\u53EF\u4EE5\u81EA\u5DF1\u52A8\u624B\u505A\u4E00\u4E2A\uFF0C\u5E26\u5B69\u5B50\u5F88\u5408\u9002\u3002\u6700\u540E\u62D0\u8FDB\u9662\u5B50\u5496\u5561\u5750\u4E00\u4F1A\u513F\uFF0C\u8001\u9662\u5B50\u7684\u5929\u4E95\u6BD4\u8857\u9762\u5B89\u9759\u5F97\u591A\u3002\u8FD9\u6761\u53EA\u662F\u6E05\u5355\uFF0C\u6392\u4E0D\u8FDB\u5F53\u5929\u65F6\u95F4\u8F74\u3002",
    routes: [
      { tag: "01", title: "\u8700\u7EE3\u5C0F\u94FA", desc: "\u770B\u7EE3\u5A18\u73B0\u573A\u8D70\u9488" },
      { tag: "02", title: "\u76AE\u5F71\u4E0E\u7AF9\u7F16", desc: "\u53EF\u4EE5\u81EA\u5DF1\u52A8\u624B\u505A\u4E00\u4E2A" },
      { tag: "03", title: "\u9662\u5B50\u5496\u5561", desc: "\u8001\u9662\u5B50\u91CC\u5750\u4E00\u4F1A\u513F" }
    ]
  }
];
var CHENGDU_SPOT_PAGES = {
  dujiangyan: {
    id: "dujiangyan",
    name: "\u90FD\u6C5F\u5830",
    cityId: "chengdu",
    cityName: "\u6210\u90FD",
    hero: CD.blueTears,
    heading: "\u90FD\u6C5F\u5830\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 112 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "dujiangyan-classic",
        title: "\u9C7C\u5634\u5230\u5B9D\u74F6\u53E3\uFF1A2 \u5C0F\u65F6\u987A\u6C34\u8D70\u6CD5",
        meta: "\u963F\u6C34 \xB7 \u6536\u85CF 1.1k \xB7 2 \u5C0F\u65F6",
        img: CD.dujiangyan,
        stops: [
          { name: "\u9C7C\u5634\u5206\u6C34\u5824", mins: 45, desc: "\u4ECE\u79BB\u5806\u516C\u56ED\u8FDB\u6765\uFF0C\u5148\u770B\u5CB7\u6C5F\u600E\u4E48\u88AB\u5206\u5F00", img: CD.dujiangyan },
          { name: "\u98DE\u6C99\u5830 \xB7 \u5B9D\u74F6\u53E3", mins: 45, desc: "\u987A\u7740\u5185\u6C5F\u8D70\uFF0C\u8BB2\u5F97\u6E05\u4E24\u5343\u5E74\u90A3\u5957\u6C34\u5229", img: CD.guanxian },
          { name: "\u5B89\u6F9C\u7D22\u6865", mins: 30, desc: "\u8FC7\u6865\u770B\u6C5F\u9762\uFF0C\u98CE\u5927\u4F46\u503C\u5F97", img: CD.blueTears }
        ]
      },
      {
        guideId: "dujiangyan-family",
        title: "\u5E26\u7238\u5988\u901B\u90FD\u6C5F\u5830\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 780 \xB7 \u534A\u65E5",
        img: CD.tea,
        covers: ["guanxian"],
        stops: [
          { name: "\u79BB\u5806\u516C\u56ED \u2192 \u5B9D\u74F6\u53E3\uFF08\u63A5\u9A73\uFF09", mins: 50, desc: "\u5C11\u8D70\u7EA6 1.6 \u516C\u91CC\uFF0C\u5750\u4E00\u6BB5\u666F\u533A\u7535\u74F6\u8F66", img: CD.dujiangyan },
          { name: "\u5357\u6865 \xB7 \u5348\u9910", mins: 70, desc: "\u6865\u5934\u5DDD\u83DC\u9986\uFF0C11 \u70B9\u524D\u5230\u80FD\u5750\u4E0A\u7A97\u8FB9", img: CD.nanqiao },
          { name: "\u704C\u53BF\u53E4\u57CE \xB7 \u53EA\u8D70\u4E00\u6761\u8857", mins: 90, desc: "\u77F3\u677F\u8DEF\u5E73\u6574\uFF0C\u901B\u5230\u5ECA\u6865\u5C31\u6298\u8FD4", img: CD.guanxian }
        ]
      },
      {
        guideId: "dujiangyan-night",
        title: "\u84DD\u773C\u6CEA\u591C\u666F\uFF1A\u4ECE\u5357\u6865\u8D70\u5230\u5CB7\u6C5F\u8FB9",
        meta: "\u591C\u6E38\u5C0F\u5468 \xB7 \u6536\u85CF 2.0k \xB7 \u591C\u6E38",
        img: CD.blueTears,
        planable: false,
        stops: [
          { name: "\u5357\u6865\u5ECA\u6865", mins: 40, desc: "\u706F\u5148\u4EAE\u8D77\u6765\uFF0C\u6865\u4E0A\u662F\u6700\u597D\u673A\u4F4D", img: CD.guanxian },
          { name: "\u5CB7\u6C5F\u8FB9\u6B65\u9053", mins: 60, desc: "\u6CBF\u6CB3\u5F80\u4E0B\u8D70\uFF0C\u84DD\u8272\u706F\u5149\u5728\u6C34\u9762\u4E0A", img: CD.blueTears },
          { name: "\u704C\u53BF\u53E4\u57CE\u591C\u5E02", mins: 50, desc: "\u56DE\u6765\u8DEF\u4E0A\u5403\u4E00\u7897\u751C\u6C34\u9762", img: CD.kuixinglou }
        ]
      }
    ]
  },
  kuanzhai: {
    id: "kuanzhai",
    name: "\u5BBD\u7A84\u5DF7\u5B50",
    cityId: "chengdu",
    cityName: "\u6210\u90FD",
    hero: CD.kuanzhai,
    heading: "\u5BBD\u7A84\u5DF7\u5B50\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 88 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "kuanzhai-slow",
        title: "\u4ECE\u4E95\u5DF7\u5B50\u5F00\u59CB\uFF1A2 \u5C0F\u65F6\u907F\u5F00\u4EBA\u6F6E",
        meta: "\u9648\u4E00\u7897 \xB7 \u6536\u85CF 940 \xB7 2 \u5C0F\u65F6",
        img: CD.kuanzhai,
        stops: [
          { name: "\u4E95\u5DF7\u5B50 \xB7 \u7816\u5899", mins: 40, desc: "\u4ECE\u8FD9\u5934\u8FDB\uFF0C\u4EBA\u6BD4\u5BBD\u5DF7\u5B50\u5C11\u4E00\u534A", img: CD.kuanzhai },
          { name: "\u5BBD\u5F84 \xB7 \u8001\u9662\u843D", mins: 50, desc: "\u6311\u5F00\u7740\u7684\u95E8\u8FDB\u53BB\u770B\u5929\u4E95", img: CD.chunxi },
          { name: "\u7A84\u5DF7\u5B50 \xB7 \u76D6\u7897\u8336", mins: 30, desc: "\u5750\u4E0B\u6B47\u811A\uFF0C\u522B\u6025\u7740\u5F80\u5916\u8D70", img: CD.renmin }
        ]
      },
      {
        guideId: "kuanzhai-food",
        title: "\u559D\u8336\u52A0\u4E32\u4E32\uFF1A\u534A\u65E5\u5E02\u4E95\u7EBF",
        meta: "\u5403\u8D27\u963F\u54F2 \xB7 \u6536\u85CF 1.5k \xB7 \u534A\u65E5",
        img: CD.kuixinglou,
        covers: ["kuixinglou"],
        stops: [
          { name: "\u4EBA\u6C11\u516C\u56ED \xB7 \u9E64\u9E23\u8336\u793E", mins: 60, desc: "\u4E00\u76D6\u7897\u8336\u80FD\u5750\u4E00\u4E0A\u5348", img: CD.renmin },
          { name: "\u5BBD\u7A84\u5DF7\u5B50 \xB7 \u4E09\u6BB5\u6162\u8D70", mins: 80, desc: "\u4E95\u5DF7\u5B50\u8FDB\u3001\u5BBD\u5DF7\u5B50\u51FA", img: CD.kuanzhai },
          { name: "\u594E\u661F\u697C\u8857 \xB7 \u5C0F\u5403", mins: 60, desc: "\u4E32\u4E32\u3001\u5192\u6912\u706B\u8FA3\u3001\u51B0\u7C89", img: CD.kuixinglou }
        ]
      },
      {
        guideId: "kuanzhai-craft",
        title: "\u5DF7\u5B50\u91CC\u7684\u624B\u4F5C\u5C0F\u5E97\u6E05\u5355",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 620 \xB7 \u624B\u4F5C",
        img: CD.craft,
        planable: false,
        stops: [
          { name: "\u8700\u7EE3\u5C0F\u94FA", mins: 40, desc: "\u770B\u7EE3\u5A18\u73B0\u573A\u8D70\u9488", img: CD.craft },
          { name: "\u76AE\u5F71\u4E0E\u7AF9\u7F16", mins: 40, desc: "\u53EF\u4EE5\u81EA\u5DF1\u52A8\u624B\u505A\u4E00\u4E2A", img: CD.chunxi },
          { name: "\u9662\u5B50\u5496\u5561", mins: 40, desc: "\u8001\u9662\u5B50\u91CC\u5750\u4E00\u4F1A\u513F", img: CD.renmin }
        ]
      }
    ]
  }
};
var COMMENTS = {
  "chengdu-4d": [
    { id: "cd-c1", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67088\u65E5 \xB7 \u53BB\u8FC7 3 \u6B21", text: "\u6309\u8FD9\u4E2A\u8D70\u771F\u7684\u4E0D\u7D2F\uFF0C\u7B2C\u4E8C\u5929\u5728\u4EBA\u6C11\u516C\u56ED\u5750\u4E86\u4E00\u4E0A\u5348\uFF0C\u6BD4\u8D76\u4E09\u4E2A\u666F\u70B9\u8212\u670D\u591A\u4E86\u3002" },
    { id: "cd-c2", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67087\u65E5 \xB7 \u6210\u90FD\u672C\u5730", text: "\u594E\u661F\u697C\u8857\u5EFA\u8BAE\u508D\u665A\u53BB\uFF0C\u4E32\u4E32\u90A3\u5BB6\u4E0D\u6392\u961F\uFF0C\u84DD\u773C\u6CEA\u8981\u5929\u5168\u9ED1\u4E86\u624D\u597D\u770B\u3002" },
    { id: "cd-c3", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67086\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u90FD\u6C5F\u5830\u7684\u7535\u74F6\u8F66\u4E00\u5B9A\u8981\u5750\uFF0C\u5E26\u8001\u4EBA\u5C11\u8D70\u5F88\u591A\u8DEF\uFF0C\u8DEF\u7EBF\u91CC\u5199\u5F97\u5F88\u6E05\u695A\u3002" }
  ],
  "chengdu-food": [
    { id: "cdf-c1", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67085\u65E5 \xB7 \u7F8E\u98DF", text: "\u770B\u5B8C\u53EA\u60F3\u9A6C\u4E0A\u53BB\u5403\u4E00\u7897\u751C\u6C34\u9762\uFF0C\u5199\u5F97\u592A\u6709\u753B\u9762\u4E86\u3002" }
  ],
  "dujiangyan-classic": [
    { id: "cdj1-c1", avatar: "\u6C34", name: "\u963F\u6C34", meta: "12\u67088\u65E5 \xB7 \u53BB\u8FC7 4 \u6B21", text: "\u6309\u6C34\u6D41\u65B9\u5411\u8D70\u4E00\u904D\u5C31\u61C2\u4E86\uFF0C\u6BD4\u5728\u95E8\u53E3\u542C\u8BB2\u89E3\u6E05\u695A\u3002" },
    { id: "cdj1-c2", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67086\u65E5 \xB7 \u6210\u90FD\u672C\u5730", text: "\u516B\u70B9\u534A\u524D\u8FDB\u56ED\uFF0C\u7D22\u6865\u4E0A\u6CA1\u4EC0\u4E48\u4EBA\uFF0C\u98CE\u5927\u4F46\u8212\u670D\u3002" },
    { id: "cdj1-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67084\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u4E24\u5C0F\u65F6\u521A\u597D\uFF0C\u8D70\u5B8C\u4E0D\u7D2F\uFF0C\u63A5\u5357\u6865\u5403\u996D\u5F88\u987A\u3002" }
  ],
  "dujiangyan-family": [
    { id: "cdj2-c1", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67087\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u7535\u74F6\u8F66\u4E00\u5B9A\u8981\u5750\uFF0C\u6700\u6652\u90A3\u6BB5\u8DEF\u76F4\u63A5\u7701\u6389\u4E86\u3002" },
    { id: "cdj2-c2", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67085\u65E5 \xB7 \u7F8E\u98DF", text: "\u5357\u6865\u6865\u5934\u90A3\u5BB6\u5341\u4E00\u70B9\u524D\u771F\u7684\u6709\u7A97\u8FB9\u4F4D\u3002" },
    { id: "cdj2-c3", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67083\u65E5 \xB7 \u6444\u5F71", text: "\u53E4\u57CE\u53EA\u8D70\u4E00\u6761\u8857\u7684\u5B89\u6392\u5F88\u514B\u5236\uFF0C\u8001\u4EBA\u4E0D\u7D2F\u3002" }
  ],
  "dujiangyan-night": [
    { id: "cdj3-c1", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67088\u65E5 \xB7 \u6444\u5F71", text: "\u5929\u5168\u9ED1\u518D\u4E0B\u53BB\uFF0C\u6C34\u9762\u90A3\u5C42\u84DD\u624D\u62CD\u5F97\u51FA\u6765\u3002" },
    { id: "cdj3-c2", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67086\u65E5 \xB7 \u6210\u90FD\u672C\u5730", text: "\u56DE\u6765\u90A3\u7897\u751C\u6C34\u9762\u522B\u7701\uFF0C\u5C31\u5728\u591C\u5E02\u53E3\u4E0A\u3002" },
    { id: "cdj3-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67082\u65E5 \xB7 \u53BB\u8FC7 3 \u6B21", text: "\u6CBF\u6CB3\u5F80\u4E0B\u8D70\u4E8C\u5341\u5206\u949F\u4EBA\u4F1A\u5C11\u5F88\u591A\uFF0C\u503C\u5F97\u591A\u8D70\u51E0\u6B65\u3002" }
  ],
  "kuanzhai-slow": [
    { id: "cdk1-c1", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67087\u65E5 \xB7 \u6162\u8D70", text: "\u53CD\u7740\u8D70\u771F\u7684\u6709\u7528\uFF0C\u4E95\u5DF7\u5B50\u90A3\u5934\u51E0\u4E4E\u6CA1\u4EBA\u3002" },
    { id: "cdk1-c2", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67085\u65E5 \xB7 \u624B\u4F5C", text: "\u8001\u9662\u843D\u7684\u5929\u4E95\u6BD4\u4E3B\u8857\u597D\u770B\uFF0C\u522B\u5149\u5728\u8857\u4E0A\u62CD\u7167\u3002" },
    { id: "cdk1-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67081\u65E5 \xB7 \u53BB\u8FC7 3 \u6B21", text: "\u7A84\u5DF7\u5B50\u90A3\u534A\u5C0F\u65F6\u8336\uFF0C\u662F\u6574\u6761\u8DEF\u7EBF\u6700\u597D\u7684\u90E8\u5206\u3002" }
  ],
  "kuanzhai-food": [
    { id: "cdk2-c1", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67088\u65E5 \xB7 \u6210\u90FD\u672C\u5730", text: "\u9E64\u9E23\u7684\u7EED\u6C34\u4E0D\u7528\u558A\uFF0C\u5750\u4E00\u4E0A\u5348\u6CA1\u4EBA\u50AC\u3002" },
    { id: "cdk2-c2", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67086\u65E5 \xB7 \u7F8E\u98DF", text: "\u594E\u661F\u697C\u8857\u508D\u665A\u53BB\uFF0C\u4E32\u4E32\u90A3\u5BB6\u4E0D\u6392\u961F\u3002" },
    { id: "cdk2-c3", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67084\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u534A\u65E5\u8282\u594F\u521A\u597D\uFF0C\u4E0B\u5348\u8FD8\u80FD\u56DE\u53BB\u6B47\u4E00\u4F1A\u513F\u3002" }
  ],
  "kuanzhai-craft": [
    { id: "cdk3-c1", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67087\u65E5 \xB7 \u624B\u4F5C", text: "\u7EE3\u5A18\u5206\u7EBF\u90A3\u6BB5\u770B\u4E86\u5F88\u4E45\uFF0C\u6BD4\u4E70\u73B0\u6210\u7684\u6709\u610F\u601D\u3002" },
    { id: "cdk3-c2", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67085\u65E5 \xB7 \u5E26\u5A03", text: "\u7AF9\u7F16\u80FD\u81EA\u5DF1\u52A8\u624B\u505A\u4E00\u4E2A\uFF0C\u5B69\u5B50\u73A9\u5F97\u4E0D\u60F3\u8D70\u3002" },
    { id: "cdk3-c3", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67083\u65E5 \xB7 \u6444\u5F71", text: "\u9662\u5B50\u5496\u5561\u7684\u5929\u4E95\u5149\u5F88\u8F6F\uFF0C\u9002\u5408\u6B47\u811A\u3002" }
  ]
};
var MY_GUIDES2 = [
  {
    id: "mine-cd-1",
    title: "\u6210\u90FD\u56DB\u65E5\uFF1A\u4ECE\u4E00\u7897\u76D6\u7897\u8336\u5F00\u59CB",
    status: "\u8349\u7A3F",
    meta: "\u6700\u540E\u7F16\u8F91 12\u67088\u65E5",
    stats: "",
    img: CD.blueTears
  }
];
var SEARCH_INDEX2 = [
  { id: "s-dujiangyan", kind: "\u666F\u70B9", name: "\u90FD\u6C5F\u5830", meta: "\u6210\u90FD \xB7 \u9C7C\u5634\u4E0E\u84DD\u773C\u6CEA \xB7 \u5EFA\u8BAE 2 \u5C0F\u65F6", img: CD.dujiangyan, to: "/spot/dujiangyan/guides" },
  { id: "s-kuanzhai", kind: "\u666F\u70B9", name: "\u5BBD\u7A84\u5DF7\u5B50", meta: "\u6210\u90FD \xB7 \u8001\u9662\u843D\u4E0E\u76D6\u7897\u8336 \xB7 2 \u5C0F\u65F6", img: CD.kuanzhai, to: "/spot/kuanzhai/guides" },
  { id: "s-jinli", kind: "\u666F\u70B9", name: "\u9526\u91CC", meta: "\u6210\u90FD \xB7 \u7EA2\u5899\u7AF9\u5F71\u65C1\u7684\u5C0F\u5403\u8857", img: CD.jinli, to: "/city/chengdu" },
  { id: "g-cd4d", kind: "\u653B\u7565", name: "\u6210\u90FD4\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565", meta: "\u5403\u8D27\u963F\u54F2 \xB7 4 \u5929 \xB7 \u6536\u85CF 1.2k", img: CD.blueTears, to: "/guides/chengdu-4d" }
];
var CHENGDU = {
  id: "chengdu",
  daysBase: DAYS_BASE2,
  daysWalk: [WALK_FIRST_DAY, ...DAYS_BASE2.slice(1)],
  hotels: HOTELS,
  hotelSwapped: HOTEL_SWAPPED,
  crowdedSpots: {
    nanqiao: {
      id: "nanqiao",
      name: "\u5357\u6865\u8001\u53F7",
      crowd: 88,
      wait: "\u7EA6 40 \u5206\u949F",
      peak: "11:30\u201313:30",
      note: "\u5348\u9910\u9AD8\u5CF0\u65F6\u6BB5\u7B49\u4F4D\u660E\u663E\uFF0C\u5F53\u524D\u53D6\u53F7\u5DF2\u6392\u5230 40 \u5206\u949F\u4EE5\u540E\uFF0C\u524D\u5F80\u53EF\u80FD\u4F1A\u5F71\u54CD\u7528\u9910\u4F53\u9A8C\u3002"
    }
  },
  alternatives: {
    nanqiao: [
      { id: "kuixinglou", name: "\u594E\u661F\u697C\u8857\u5C0F\u5403", crowd: 35, desc: "\u4E32\u4E32 \xB7 \u5192\u6912\u706B\u8FA3 \xB7 \u51B0\u7C89", meta: "\u4EBA\u6D41\u7EA6 35% \xB7 \u6B65\u884C\u7EA6 10 \u5206\u949F", img: CD.kuixinglou, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u5357\u6865\u8001\u53F7\u66FF\u6362\u4E3A\u594E\u661F\u697C\u8857\u5C0F\u5403 \xB7 \u4EBA\u6D41\u7EA6 35%", summary: "\u5357\u6865\u8001\u53F7 \u2192 \u594E\u661F\u697C\u8857\u5C0F\u5403 \xB7 \u907F\u5F00 88% \u5348\u9910\u9AD8\u5CF0" },
      { id: "zhongyazi", name: "\u949F\u9E2D\u5B50", crowd: 42, desc: "\u5364\u5473\u4E0E\u5DDD\u5473\u5C0F\u789F \xB7 \u7FFB\u53F0\u5FEB", meta: "\u4EBA\u6D41\u7EA6 42% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", img: CD.nanqiao, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u5357\u6865\u8001\u53F7\u66FF\u6362\u4E3A\u949F\u9E2D\u5B50 \xB7 \u4EBA\u6D41\u7EA6 42% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", summary: "\u5357\u6865\u8001\u53F7 \u2192 \u949F\u9E2D\u5B50 \xB7 \u5C11\u7B49\u4F4D\u7EA6 30 \u5206\u949F" }
    ]
  },
  crowdSpotId: "nanqiao",
  kindText: KIND_TEXT,
  planNote: PLAN_NOTE,
  routeNote: ROUTE_NOTE,
  chatOptions: CHAT_OPTIONS,
  chatBefore: CHAT_BEFORE,
  chatQuick: [
    { label: "\u6362\u4E00\u5BB6\u9152\u5E97", to: "hotel" },
    { label: "\u628A\u51FA\u53D1\u65F6\u95F4\u632A\u540E", to: "time" },
    { label: "\u591A\u7559 1 \u5C0F\u65F6\u4F11\u606F", to: "relax" },
    { label: "\u4E0A\u5348\u6709\u4E8B", to: "busy" }
  ],
  guides: GUIDES2,
  spotPages: CHENGDU_SPOT_PAGES,
  comments: COMMENTS,
  myGuides: MY_GUIDES2,
  searchIndex: SEARCH_INDEX2,
  hotSearch: ["\u6210\u90FD", "\u90FD\u6C5F\u5830", "\u5BBD\u7A84\u5DF7\u5B50", "\u84DD\u773C\u6CEA"],
  coords: {
    dujiangyan: { x: 17, y: 78, label: "right" },
    nanqiao: { x: 42, y: 57, label: "right" },
    "nanqiao->kuixinglou": { x: 42, y: 57, label: "right" },
    "nanqiao->zhongyazi": { x: 42, y: 57, label: "right" },
    guanxian: { x: 60, y: 45, label: "right" },
    "blue-tears": { x: 84, y: 27, label: "right" },
    renmin: { x: 24, y: 36, label: "right" },
    kuanzhai: { x: 48, y: 58, label: "right" },
    kuixinglou: { x: 72, y: 76, label: "left" },
    wuhou: { x: 30, y: 62, label: "right" },
    jinli: { x: 70, y: 34, label: "left" },
    jinjiang: { x: 24, y: 12, label: "right" },
    panda: { x: 46, y: 40, label: "right" },
    chunxi: { x: 68, y: 68, label: "right" },
    taikoo: { x: 80, y: 50, label: "left" },
    hotel: { x: 46, y: 90, label: "right" }
  },
  rules: {
    walkFirstDay: WALK_FIRST_DAY
  },
  copy: {
    name: "\u6210\u90FD",
    tripTitle: (days) => `\u6210\u90FD \xB7 ${days}\u65E5\u6162\u6E38`,
    heroTitle: "\u6210\u90FD\uFF0C\u6162\u4E00\u70B9\u901B",
    heroSub: "\u4E00\u7897\u76D6\u7897\u8336\uFF0C\u5750\u51FA\u6574\u5EA7\u57CE\u7684\u95F2",
    heroImg: CD.blueTears,
    heroAlt: "\u90FD\u6C5F\u5830\u84DD\u773C\u6CEA\u591C\u666F",
    cityCardImg: IMG.chengdu,
    currentSpotFallback: "\u90FD\u6C5F\u5830\u666F\u533A",
    nextCard: { img: CD.nanqiao, alt: "\u5357\u6865\u8001\u53F7", title: "\u5357\u6865\u8001\u53F7\u5348\u9910", sub: "\u8DDD\u90FD\u6C5F\u5830\u6B65\u884C\u7EA6 12 \u5206\u949F", meta: "\u4E0B\u4E00\u7AD9 \xB7 12:30" },
    sheet: {
      sub: "\u7B2C 1 \u5929 \xB7 10:00\u201311:30 \xB7 \u9C7C\u5634 \u2192 \u5B9D\u74F6\u53E3",
      spotPath: "/spot/dujiangyan/guides",
      spotName: "\u90FD\u6C5F\u5830",
      spotSub: "\u90FD\u6C5F\u5830\u76F8\u5173\u7684 3 \u6761\u8DEF\u7EBF\u4E0E\u4F53\u9A8C",
      recordSub: "\u4FDD\u5B58\u5230\u4ECA\u5929\u7684\u90FD\u6C5F\u5830\u6761\u76EE"
    },
    journalLine: "\u6700\u559C\u6B22\u7684\u8FD8\u662F\u4EBA\u6C11\u516C\u56ED\u90A3\u676F\u6CA1\u559D\u5B8C\u7684\u76D6\u7897\u8336\u3002",
    commentPlaceholder: "\u6BD4\u5982\uFF1A\u84DD\u773C\u6CEA\u8981\u5929\u5168\u9ED1\u4E86\u624D\u6700\u597D\u770B\uFF0C\u522B\u53BB\u592A\u65E9\u3002",
    draft: {
      title: "\u6210\u90FD\u56DB\u65E5\uFF1A\u4ECE\u4E00\u7897\u76D6\u7897\u8336\u5F00\u59CB",
      route: "\u90FD\u6C5F\u5830 \u2192 \u5357\u6865 \u2192 \u704C\u53BF\u53E4\u57CE \u2192 \u5BBD\u7A84\u5DF7\u5B50",
      feeling: "\u6E05\u6668\u7684\u90FD\u6C5F\u5830\u5F88\u5B89\u9759\uFF0C\u4ECE\u9C7C\u5634\u987A\u7740\u5185\u6C5F\u8D70\u5230\u5B9D\u74F6\u53E3\u3002\u4E2D\u5348\u5728\u5357\u6865\u5403\u4E86\u592B\u59BB\u80BA\u7247\uFF0C\u4E0B\u5348\u901B\u704C\u53BF\u53E4\u57CE\uFF0C\u5929\u9ED1\u540E\u5CB7\u6C5F\u8FB9\u7684\u84DD\u773C\u6CEA\u4EAE\u8D77\u6765\u3002\u7B2C\u4E8C\u5929\u5728\u4EBA\u6C11\u516C\u56ED\u5750\u4E86\u4E00\u4E0A\u5348\uFF0C\u4EC0\u4E48\u4E5F\u6CA1\u505A\u3002"
    },
    planIntro: "\u4E00\u4EFD\u6162\u6E38\u6210\u90FD\u7684\u4E13\u5C5E\u8BA1\u5212",
    planHint: "\u9009\u51E0\u5929\u5C31\u53EA\u6392\u51E0\u5929\uFF08\u8FD9\u6761\u6210\u90FD\u7EBF\u8DEF\u6700\u957F 4 \u5929\uFF09\uFF0C\u5929\u6570\u4E0D\u540C\uFF0C\u884C\u7A0B\u548C\u52A9\u624B\u8BF4\u6CD5\u90FD\u4F1A\u8DDF\u7740\u53D8\u3002",
    assistantIntro: "\u6211\u60F3\u8C03\u6574\u8FD9\u8D9F\u6210\u90FD\u884C\u7A0B",
    meDuring: "\u6210\u90FD\u7B2C 1 \u5929 \xB7 \u6B63\u5728\u6E38\u89C8\u90FD\u6C5F\u5830",
    meAfter: (dayLabel2) => `\u5B8C\u6210\u6210\u90FD${dayLabel2}\u65E5\u6162\u6E38 \xB7 \u7559\u4F4F\u6BCF\u4E00\u6B65`,
    publishMeta: "\u6210\u90FD \xB7 4 \u5929 \xB7 \u90FD\u6C5F\u5830 / \u5BBD\u7A84\u5DF7\u5B50 / \u9526\u91CC",
    myGuideMeta: "\u521A\u521A\u53D1\u5E03 \xB7 \u6210\u90FD \xB7 4 \u5929",
    crowdAnchorName: "\u5357\u6865\u8001\u53F7",
    homeDuringSub: "\u6210\u90FD \xB7 \u7B2C 1 \u5929"
  }
};

// ../web/src/data/suzhou.ts
var SZ = {
  zhuozhengyuan: "/img/zhuozhengyuan.jpg",
  liuyuan: "/img/liuyuan.jpg",
  suzhou: "/img/suzhou.jpg",
  food: "/img/hefang-food.jpg",
  pingjiang: "/img/canal-wide.jpg",
  shantang: "/img/canal-boat.jpg",
  xiyuan: "/img/lingyin-hall.jpg",
  hanshan: "/img/lingyin.jpg",
  fengqiao: "/img/canal-boat.jpg",
  museum: "/img/suzhou.jpg",
  shizilin: "/img/zhuozhengyuan.jpg",
  shiquanjie: "/img/hefang.jpg",
  wangshiyuan: "/img/liuyuan.jpg",
  tongli: "/img/canal-boat.jpg",
  zhuangyuan: "/img/hefang-food.jpg",
  tuisiyuan: "/img/suzhou.jpg",
  sanqiao: "/img/canal-wide.jpg",
  tea: "/img/longjing.jpg"
};
var DAYS_BASE3 = [
  {
    n: 1,
    label: "\u7B2C 1 \u5929",
    date: "12\u67085\u65E5",
    area: "\u62D9\u653F\u56ED \xB7 \u5E73\u6C5F\u8DEF",
    summary: "\u4ECE\u4E00\u5EA7\u56ED\u6797\u5F00\u59CB\uFF0C\u6CBF\u7740\u6C34\u5DF7\u8D70\u8FDB\u59D1\u82CF",
    route: "\u62D9\u653F\u56ED \u2192 \u677E\u9E64\u697C\u5348\u9910 \u2192 \u5E73\u6C5F\u8DEF \u2192 \u4E03\u91CC\u5C71\u5858\u591C\u666F",
    duration: "\u5168\u5929 + \u591C\u6E38",
    spots: [
      { id: "zhuozhengyuan", time: "09:00", name: "\u62D9\u653F\u56ED", desc: "\u8FDC\u9999\u5802 \xB7 \u5C0F\u98DE\u8679 \xB7 \u89C1\u5C71\u697C", img: SZ.zhuozhengyuan, meta: "\u5EFA\u8BAE 2.5 \u5C0F\u65F6" },
      { id: "songhelou", time: "12:30", name: "\u677E\u9E64\u697C\u5348\u9910", desc: "\u89C2\u524D\u8857\u8001\u5B57\u53F7 \xB7 \u677E\u9F20\u9CDC\u9C7C", img: SZ.food, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "pingjiang", time: "14:30", name: "\u5E73\u6C5F\u8DEF", desc: "\u6C34\u5DF7\u4E0E\u8BC4\u5F39 \xB7 \u6162\u6162\u8D70\u5230\u508D\u665A", img: SZ.pingjiang, meta: "\u7EA6 2.5 \u5C0F\u65F6" },
      { id: "shantang", time: "18:30", name: "\u4E03\u91CC\u5C71\u5858\u591C\u666F", desc: "\u706F\u7B3C\u4EAE\u8D77 \xB7 \u6CBF\u6CB3\u8D70\u5230\u6E21\u50E7\u6865", img: SZ.shantang, meta: "\u591C\u95F4" }
    ]
  },
  {
    n: 2,
    label: "\u7B2C 2 \u5929",
    date: "12\u67086\u65E5",
    area: "\u7559\u56ED \xB7 \u5BD2\u5C71\u5BFA",
    summary: "\u56ED\u6797\u7684\u7A97\uFF0C\u5BFA\u5E99\u7684\u949F\uFF0C\u4E00\u6761\u7EBF\u8D70\u5B8C",
    route: "\u7559\u56ED \u2192 \u897F\u56ED\u5BFA\u7D20\u9762 \u2192 \u5BD2\u5C71\u5BFA \u2192 \u67AB\u6865\u591C\u6CCA",
    duration: "\u5168\u5929",
    spots: [
      { id: "liuyuan", time: "09:30", name: "\u7559\u56ED", desc: "\u51A0\u4E91\u5CF0 \xB7 \u6960\u6728\u6BBF \xB7 \u82B1\u7A97\u957F\u5ECA", img: SZ.liuyuan, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "xiyuan", time: "12:00", name: "\u897F\u56ED\u5BFA\u7D20\u9762", desc: "\u5BFA\u91CC\u7D20\u9762 \xB7 \u987A\u624B\u5582\u5582\u9E3D\u5B50", img: SZ.xiyuan, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "hanshan", time: "14:00", name: "\u5BD2\u5C71\u5BFA", desc: "\u67AB\u6865\u591C\u6CCA\u5904 \xB7 \u949F\u58F0\u4E0E\u53E4\u7891", img: SZ.hanshan, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "fengqiao", time: "17:00", name: "\u67AB\u6865\u591C\u6CCA", desc: "\u8FD0\u6CB3\u8FB9\u770B\u843D\u65E5 \xB7 \u7B49\u706F\u5149\u4EAE\u8D77", img: SZ.fengqiao, meta: "\u508D\u665A \xB7 \u7EA6 1.5 \u5C0F\u65F6" }
    ]
  },
  {
    n: 3,
    label: "\u7B2C 3 \u5929",
    date: "12\u67087\u65E5",
    area: "\u82CF\u5DDE\u535A\u7269\u9986 \xB7 \u72EE\u5B50\u6797",
    summary: "\u5EFA\u7B51\u3001\u5047\u5C71\u3001\u9762\u9986\u4E0E\u591C\u82B1\u56ED\uFF0C\u4E00\u5929\u90FD\u5728\u57CE\u91CC",
    route: "\u82CF\u5DDE\u535A\u7269\u9986 \u2192 \u72EE\u5B50\u6797 \u2192 \u5341\u5168\u8857 \u2192 \u7F51\u5E08\u56ED",
    duration: "\u5168\u5929",
    spots: [
      { id: "suzhou-museum", time: "09:00", name: "\u82CF\u5DDE\u535A\u7269\u9986", desc: "\u8D1D\u807F\u94ED\u7684\u51E0\u4F55\u56ED\u6797 \xB7 \u9700\u63D0\u524D\u9884\u7EA6", img: SZ.museum, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "shizilin", time: "11:30", name: "\u72EE\u5B50\u6797", desc: "\u592A\u6E56\u77F3\u5047\u5C71 \xB7 \u94BB\u4E00\u94BB\u77F3\u5934\u8FF7\u5BAB", img: SZ.shizilin, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "shiquanjie", time: "14:30", name: "\u5341\u5168\u8857\u5348\u9910", desc: "\u82CF\u5F0F\u9762\u4E0E\u5496\u5561\u9986 \xB7 \u8857\u8FB9\u968F\u610F\u5750", img: SZ.shiquanjie, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "wangshiyuan", time: "17:30", name: "\u7F51\u5E08\u56ED", desc: "\u5C0F\u5DE7\u56ED\u6797 \xB7 \u591C\u82B1\u56ED\u5F00\u653E", img: SZ.wangshiyuan, meta: "\u7EA6 2 \u5C0F\u65F6" }
    ]
  },
  {
    n: 4,
    label: "\u7B2C 4 \u5929",
    date: "12\u67088\u65E5",
    area: "\u540C\u91CC \xB7 \u6C34\u4E61",
    summary: "\u51FA\u57CE\u534A\u5C0F\u65F6\uFF0C\u4F4F\u8FDB\u6C34\u4E61\u7684\u6162\u91CC",
    route: "\u540C\u91CC\u53E4\u9547 \u2192 \u72B6\u5143\u8E44\u5348\u9910 \u2192 \u9000\u601D\u56ED \u2192 \u540C\u91CC\u4E09\u6865",
    duration: "\u5168\u5929",
    spots: [
      { id: "tongli", time: "09:30", name: "\u540C\u91CC\u53E4\u9547", desc: "\u6C34\u5DF7\u6447\u6A79 \xB7 \u6E05\u6668\u6700\u5B89\u9759", img: SZ.tongli, meta: "\u7EA6 2.5 \u5C0F\u65F6" },
      { id: "zhuangyuan", time: "12:30", name: "\u72B6\u5143\u8E44\u5348\u9910", desc: "\u540C\u91CC\u8001\u8857 \xB7 \u9171\u9999\u8F6F\u7CEF", img: SZ.zhuangyuan, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "tuisiyuan", time: "14:30", name: "\u9000\u601D\u56ED", desc: "\u8D34\u6C34\u800C\u5EFA \xB7 \u4E00\u6B65\u4E00\u666F", img: SZ.tuisiyuan, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "sanqiao", time: "17:00", name: "\u540C\u91CC\u4E09\u6865", desc: "\u592A\u5E73\u6865 \xB7 \u5409\u5229\u6865 \xB7 \u957F\u5E86\u6865", img: SZ.sanqiao, meta: "\u508D\u665A \xB7 \u7EA6 1.5 \u5C0F\u65F6" }
    ]
  }
];
var WALK_FIRST_DAY2 = {
  ...DAYS_BASE3[0],
  summary: "\u62D9\u653F\u56ED\u77ED\u7EBF \xB7 \u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u51CF\u5C11\u6B65\u884C",
  route: "\u62D9\u653F\u56ED \u2192 \u677E\u9E64\u697C\u5348\u9910 \u2192 \u5E73\u6C5F\u8DEF \u2192 \u4E03\u91CC\u5C71\u5858\u591C\u666F",
  spots: [
    { id: "zhuozhengyuan", time: "10:00", name: "\u62D9\u653F\u56ED", desc: "\u8FDC\u9999\u5802 \xB7 \u5C0F\u98DE\u8679 \xB7 \u89C1\u5C71\u697C", img: SZ.zhuozhengyuan, meta: "\u6B65\u884C\u7EA6 600 \u7C73" },
    { id: "songhelou", time: "12:30", name: "\u677E\u9E64\u697C\u5348\u9910", desc: "\u89C2\u524D\u8857\u8001\u5B57\u53F7 \xB7 \u677E\u9F20\u9CDC\u9C7C", img: SZ.food, meta: "\u65F6\u95F4\u4E0D\u53D8" },
    { id: "pingjiang", time: "14:30", name: "\u5E73\u6C5F\u8DEF", desc: "\u6C34\u5DF7\u4E0E\u8BC4\u5F39 \xB7 \u51CF\u5C11\u9014\u4E2D\u5F92\u6B65", img: SZ.pingjiang, meta: "2.5 \u5C0F\u65F6" },
    { id: "shantang", time: "17:30", name: "\u4E03\u91CC\u5C71\u5858\u591C\u666F", desc: "\u706F\u7B3C\u4EAE\u8D77 \xB7 \u6CBF\u6CB3\u8D70\u5230\u6E21\u50E7\u6865", img: SZ.shantang, meta: "\u591C\u95F4" }
  ]
};
var HOTELS2 = {
  \u8212\u9002\u578B: { name: "\u89C2\u524D\u8857 \xB7 \u82CF\u97F5\u9152\u5E97", desc: "\u53E4\u57CE\u533A\u4E2D\u5FC3 \xB7 \u8D70\u5230\u5E73\u6C5F\u8DEF 10 \u5206\u949F", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5620/\u665A" },
  \u7ECF\u6D4E\u578B: { name: "\u5E73\u6C5F\u8DEF\u5FEB\u6377\u9152\u5E97", desc: "\u5730\u94C1\u53E3 \xB7 \u5E72\u51C0\u591F\u7528", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5280/\u665A" },
  \u6C11\u5BBF: { name: "\u5E73\u6C5F\u8DEF \xB7 \u5C0F\u9662\u6C11\u5BBF", desc: "\u767D\u5899\u9EDB\u74E6 \xB7 \u9662\u5B50\u91CC\u6709\u6787\u6777\u6811", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5430/\u665A" }
};
var HOTEL_SWAPPED2 = {
  name: "\u5E73\u6C5F\u8DEF\u9152\u5E97",
  desc: "\u6CB3\u7554 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u623F",
  meta: "\u542B\u65E9\u9910 \xB7 \u5DF2\u6309\u504F\u597D\u6362\u8FC7"
};
var KIND_TEXT2 = {
  walk: "\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5C11\u8D70\u7EA6 1 \u516C\u91CC",
  relax: "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u5E73\u6C5F\u8DEF\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var PLAN_NOTE2 = {
  walk: "\u62D9\u653F\u56ED\u77ED\u7EBF\u5C11\u8D70\u7EA6 1.5 \u516C\u91CC \xB7 \u5348\u9910\u4E0D\u53D8",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u4ECE\u5348\u9910\u5F00\u59CB\uFF0C\u62D9\u653F\u56ED\u632A\u5230\u4E0B\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u5E73\u6C5F\u8DEF\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var ROUTE_NOTE2 = {
  short: "\u62D9\u653F\u56ED\u77ED\u7EBF \xB7 \u5C11\u8D70\u7EA6 1.5 \u516C\u91CC \xB7 \u666F\u70B9\u63A5\u9A73",
  tea: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  morning: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  idle: "\u8DEF\u7EBF\u4E3A\u5927\u81F4\u793A\u610F \xB7 \u70B9\u51FB\u7AD9\u70B9\u53EF\u67E5\u770B\u5F53\u5929\u5B89\u6392",
  walk: "\u62D9\u653F\u56ED\u77ED\u7EBF \xB7 \u5C11\u8D70\u7EA6 1.5 \u516C\u91CC \xB7 \u666F\u70B9\u63A5\u9A73",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6 1 \u5C0F\u65F6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u5230\u5E73\u6C5F\u8DEF \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E86\u4E00\u4E2A\u70B9"
};
var plan2 = (id, title, lines, effect, cta, summary, kind, tag) => ({ id, tag, title, lines, effect, cta, summary, kind });
var CHAT_OPTIONS2 = {
  time: {
    intent: "\u6211\u60F3\u628A\u660E\u5929\u7684\u884C\u7A0B\u6539\u665A\u4E00\u70B9\u51FA\u53D1",
    reason: "\u6628\u5929\u592A\u7D2F\u4E86",
    ask: "\u597D\u7684\uFF0C\u60F3\u5148\u4E86\u89E3\u4E00\u4E0B\uFF1A\u662F\u56E0\u4E3A\u6628\u5929\u8D70\u7D2F\u4E86\uFF0C\u8FD8\u662F\u60F3\u591A\u7761\u4E00\u4F1A\u513F\uFF1F\u4E5F\u53EF\u4EE5\u544A\u8BC9\u6211\u5176\u4ED6\u539F\u56E0\u3002",
    chips: ["\u6628\u5929\u592A\u7D2F\u4E86", "\u60F3\u653E\u677E", "\u4E34\u65F6\u6709\u4E8B"],
    reply: "\u77E5\u9053\u4E86\uFF0C\u6628\u5929\u8D70\u5F97\u786E\u5B9E\u591A\u3002\u660E\u5929\u7684\u62D9\u653F\u56ED\u6309\u4F60\u7684\u4F53\u529B\u6539\u6210\u77ED\u7EBF\uFF0C\u56ED\u91CC\u5C11\u7ED5\u4E00\u5708\uFF0C\u677E\u9E64\u697C\u5348\u9910\u548C\u5E73\u6C5F\u8DEF\u7684\u65F6\u95F4\u90FD\u4FDD\u6301\u4E0D\u53D8\u3002",
    plans: [
      plan2("A", "\u65B9\u6848 A \xB7 \u62D9\u653F\u56ED\u77ED\u7EBF\uFF0B\u63A5\u9A73", ["\u62D9\u653F\u56ED\u6B65\u884C 2.5 \u516C\u91CC \u2192 \u7EA6 1 \u516C\u91CC", "\u677E\u9E64\u697C\u5348\u9910 12:30 \u4E0D\u53D8 \xB7 \u666F\u70B9\u4E4B\u95F4\u6253\u8F66\u63A5\u9A73", "\u5E73\u6C5F\u8DEF\u4E0E\u5C71\u5858\u591C\u666F\u4FDD\u7559\uFF0C\u51CF\u5C11\u9014\u4E2D\u5F92\u6B65"], "\u5F71\u54CD\uFF1A\u5C11\u8D70\u7EA6 1.5 \u516C\u91CC\uFF0C\u5348\u9910\u4E0E\u8FD4\u7A0B\u65F6\u95F4\u4E0D\u53D8", "\u786E\u8BA4\u5C11\u8D70\u8DEF\u65B9\u6848", "\u62D9\u653F\u56ED\u77ED\u7EBF\u5C11\u8D70\u7EA6 1.5 \u516C\u91CC \xB7 \u5348\u9910\u4E0D\u53D8", "walk", "\u63A8\u8350"),
      plan2("B", "\u65B9\u6848 B \xB7 \u7F29\u51CF\u4E00\u4E2A\u666F\u70B9", ["\u4FDD\u7559\u5348\u9910\u548C\u5C71\u5858\u591C\u666F\uFF0C\u6539\u4E3A\u8BC4\u5F39\u8336\u9986\u4F11\u606F 1 \u5C0F\u65F6", "\u5E73\u6C5F\u8DEF\u53D6\u6D88\uFF0C\u4E0B\u5348\u66F4\u5BBD\u677E"], "\u5F71\u54CD\uFF1A\u5C11\u53BB 1 \u4E2A\u666F\u70B9\uFF0C\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F", "\u786E\u8BA4\u7F29\u51CF\u666F\u70B9", "\u5C11\u53BB\u300C\u5E73\u6C5F\u8DEF\u300D \xB7 \u4E0B\u5348\u7559\u51FA\u5B8C\u6574\u4F11\u606F\u65F6\u95F4", "cut")
    ]
  },
  relax: {
    intent: "\u4ECA\u5929\u60F3\u653E\u677E\u4E00\u70B9\uFF0C\u4E0D\u60F3\u8D76\u666F\u70B9",
    reason: "\u60F3\u591A\u5750\u4E00\u4F1A\u513F",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u662F\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF0C\u8FD8\u662F\u60F3\u7559\u51FA\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u542C\u8BC4\u5F39\uFF1F",
    chips: ["\u60F3\u5C11\u8D70\u8DEF", "\u60F3\u542C\u8BC4\u5F39", "\u5E26\u8001\u4EBA\u6162\u4E00\u70B9"],
    reply: "\u597D\uFF0C\u4E0B\u5348\u7ED9\u4F60\u63D2 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u665A\u4E0A\u53BB\u5C71\u5858\u770B\u706F\u7684\u65F6\u95F4\u5F80\u540E\u632A\u4E00\u70B9\uFF0C\u4E0D\u7528\u8D76\u3002",
    plans: [
      plan2("A", "\u65B9\u6848 A \xB7 \u4E0B\u5348\u8BC4\u5F39\u8336\u9986", ["\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F", "\u540E\u9762\u5404\u7AD9\u6574\u4F53\u987A\u5EF6 1 \u5C0F\u65F6", "\u4E03\u91CC\u5C71\u5858\u591C\u666F\u4FDD\u7559"], "\u5F71\u54CD\uFF1A\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F\uFF0C\u6700\u540E\u4E00\u7AD9\u987A\u5EF6", "\u786E\u8BA4\u653E\u677E\u65B9\u6848", "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u6574\u4F53\u987A\u5EF6", "relax", "\u63A8\u8350")
    ]
  },
  busy: {
    intent: "\u660E\u5929\u4E0A\u5348\u4E34\u65F6\u6709\u4E8B\uFF0C\u6CA1\u529E\u6CD5\u6309\u539F\u8BA1\u5212\u51FA\u53D1",
    reason: "\u4E0A\u5348\u6709\u4E8B",
    ask: "\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u5E72\u8106\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    chips: ["\u5FD9\u5230\u4E2D\u5348", "\u5FD9\u5230\u4E0B\u5348", "\u53EA\u662F\u665A\u4E00\u70B9"],
    reply: "\u660E\u767D\uFF0C\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\uFF0C\u5C71\u5858\u591C\u666F\u8FD8\u7559\u7740\u3002",
    plans: [
      plan2("A", "\u65B9\u6848 A \xB7 \u4E0A\u5348\u7559\u7A7A", ["\u4E0A\u5348\u4E0D\u6392\u666F\u70B9\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348", "\u540E\u9762\u5404\u7AD9\u987A\u5EF6 2 \u5C0F\u65F6", "\u591C\u6E38\u7167\u65E7\u4F46\u65F6\u95F4\u540E\u79FB"], "\u5F71\u54CD\uFF1A\u4E0A\u5348\u7A7A\u51FA\u6765\uFF0C\u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "\u786E\u8BA4\u4E0A\u5348\u7559\u7A7A", "\u4E0A\u5348\u7559\u7A7A \xB7 \u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "busy", "\u63A8\u8350")
    ]
  },
  hotel: {
    intent: "\u4ECA\u665A\u60F3\u6362\u4E2A\u5730\u65B9\u4F4F\uFF0C\u6700\u597D\u79BB\u5E73\u6C5F\u8DEF\u8FD1\u4E00\u70B9",
    reason: "\u60F3\u4F4F\u5F97\u5B89\u9759\u4E9B",
    ask: "\u60F3\u4F4F\u5E73\u6C5F\u8DEF\u8FB9\u770B\u6C34\u5DF7\uFF0C\u8FD8\u662F\u66F4\u60F3\u6328\u7740\u89C2\u524D\u8857\u65B9\u4FBF\u901B\uFF1F",
    chips: ["\u5E73\u6C5F\u8DEF\u8FB9", "\u89C2\u524D\u8857\u9644\u8FD1", "\u5B89\u9759\u7684\u9662\u5B50"],
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u5E73\u6C5F\u8DEF\u7684\u9152\u5E97\uFF0C\u5F53\u5929\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\uFF0C\u65E9\u4E0A\u4E5F\u4E0D\u7528\u6253\u8F66\u3002",
    plans: [
      plan2("A", "\u6362\u4F4F\u5BBF \xB7 \u6362\u5230\u5E73\u6C5F\u8DEF", ["\u6BCF\u665A\u4F4F\u5E73\u6C5F\u8DEF \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u9152\u5E97", "\u65E9\u4E0A\u51FA\u53D1\u5C11\u6253\u8F66 15 \u5206\u949F", "\u623F\u5DEE\u7EA6 +120 \u5143/\u665A"], "\u5F71\u54CD\uFF1A\u5269\u4E0B\u51E0\u665A\u540C\u4E00\u5BB6\uFF0C\u884C\u674E\u4E0D\u7528\u642C", "\u786E\u8BA4\u6362\u9152\u5E97", "\u4F4F\u5BBF\u6362\u6210\u5E73\u6C5F\u8DEF\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F", "hotel", "\u63A8\u8350")
    ]
  }
};
var CHAT_BEFORE2 = {
  time: {
    ...CHAT_OPTIONS2.time,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u884C\u7A0B\u63A8\u8FDF\u4E00\u70B9\u51FA\u53D1",
    ask: "\u597D\u7684\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u5B89\u6392\u53EF\u4EE5\u8C03\u3002\u662F\u60F3\u665A\u4E00\u70B9\u51FA\u95E8\uFF0C\u8FD8\u662F\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF1F",
    reply: "\u77E5\u9053\u4E86\u3002\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u62D9\u653F\u56ED\u6539\u6210\u77ED\u7EBF\uFF0C\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u677E\u9E64\u697C\u5348\u9910\u548C\u5C71\u5858\u591C\u666F\u7684\u65F6\u95F4\u90FD\u4E0D\u53D8\u3002"
  },
  relax: {
    ...CHAT_OPTIONS2.relax,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u8282\u594F\u653E\u6162\u4E00\u70B9",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u60F3\u5C11\u8D70\u70B9\u8DEF\uFF0C\u8FD8\u662F\u60F3\u7559\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u542C\u8BC4\u5F39\uFF1F",
    reply: "\u597D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0B\u5348\u63D2 1 \u5C0F\u65F6\u8BC4\u5F39\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u4E0D\u7528\u8D76\u3002"
  },
  busy: {
    ...CHAT_OPTIONS2.busy,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u4E0A\u5348\u7559\u7A7A",
    ask: "\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    reply: "\u660E\u767D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\u3002"
  },
  hotel: {
    ...CHAT_OPTIONS2.hotel,
    intent: "\u6211\u60F3\u6362\u4E00\u5BB6\u9152\u5E97\u4F4F",
    ask: "\u597D\u7684\uFF0C\u4F4F\u5BBF\u53EF\u4EE5\u6362\u3002\u60F3\u4F4F\u5E73\u6C5F\u8DEF\u8FB9\uFF0C\u8FD8\u662F\u66F4\u5B89\u9759\u4E00\u70B9\u7684\u5730\u65B9\uFF1F",
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u5E73\u6C5F\u8DEF\u7684\u9152\u5E97\uFF0C\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\u3002"
  }
};
var GUIDES3 = [
  {
    id: "suzhou-4d",
    title: "\u82CF\u5DDE4\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565",
    cardTitle: "\u82CF\u5DDE4\u65E5\u6162\u6E38\u8DEF\u7EBF",
    author: "\u56ED\u6797\u91CC\u7684\u963F\u6F84",
    meta: "\u82CF\u5DDE\u65C5\u884C \xB7 \u56ED\u6797\u4E0E\u6C34\u5DF7",
    city: "\u82CF\u5DDE",
    caption: "\u4ECE\u4E00\u5EA7\u56ED\u6797\u5F00\u59CB\uFF0C\u628A\u59D1\u82CF\u7684\u6162\u8D70\u6210\u4E00\u6761\u7EBF",
    routeNote: "4 \u5929 \xB7 \u6162\u6E38\u53CB\u597D \xB7 \u56ED\u6797\u4E0E\u6C34\u4E61",
    img: SZ.zhuozhengyuan,
    likes: 1460,
    comments: 96,
    routes: [
      { tag: "01", title: "\u62D9\u653F\u56ED \xB7 \u5E73\u6C5F\u8DEF", desc: "\u4ECE\u56ED\u6797\u8D70\u5230\u6C34\u5DF7\uFF0C\u665A\u4E0A\u53BB\u5C71\u5858\u770B\u706F" },
      { tag: "02", title: "\u7559\u56ED \xB7 \u5BD2\u5C71\u5BFA", desc: "\u82B1\u7A97\u3001\u7D20\u9762\u4E0E\u67AB\u6865\u591C\u6CCA" },
      { tag: "03", title: "\u82CF\u535A \xB7 \u72EE\u5B50\u6797", desc: "\u8D1D\u807F\u94ED\u7684\u5EFA\u7B51\u4E0E\u5047\u5C71\u8FF7\u5BAB\uFF0C\u987A\u8DEF\u5341\u5168\u8857" },
      { tag: "04", title: "\u540C\u91CC \xB7 \u9000\u601D\u56ED", desc: "\u51FA\u57CE\u8FDB\u53E4\u9547\uFF0C\u6447\u6A79\u8239\u6162\u6E38\u4E00\u5929" }
    ],
    intro: "\u82CF\u5DDE\u4E0D\u9002\u5408\u8D76\u3002\u56DB\u5929\u91CC\u628A\u56ED\u6797\u653E\u5728\u4E0A\u5348\uFF0C\u4E0B\u5348\u7559\u7ED9\u6C34\u5DF7\u3001\u9762\u9986\u548C\u8336\u9986\uFF0C\u665A\u4E0A\u627E\u4E00\u5904\u706F\u5F71\u770B\u6C34\u3002\u5E26\u8001\u4EBA\u6216\u5B69\u5B50\u4E5F\u80FD\u7167\u7740\u8D70\u3002",
    body: "\u7B2C\u4E00\u5929\u5148\u53BB\u62D9\u653F\u56ED\uFF0C\u4ECE\u8FDC\u9999\u5802\u8D70\u5230\u5C0F\u98DE\u8679\uFF0C\u4E2D\u5348\u5230\u89C2\u524D\u8857\u7684\u677E\u9E64\u697C\u5403\u677E\u9F20\u9CDC\u9C7C\uFF0C\u4E0B\u5348\u6CBF\u5E73\u6C5F\u8DEF\u6162\u6162\u8D70\uFF0C\u5929\u9ED1\u540E\u53BB\u4E03\u91CC\u5C71\u5858\u770B\u706F\u3002\u7B2C\u4E8C\u5929\u53BB\u7559\u56ED\uFF0C\u82B1\u7A97\u957F\u5ECA\u548C\u51A0\u4E91\u5CF0\u662F\u91CD\u70B9\uFF0C\u4E2D\u5348\u5728\u897F\u56ED\u5BFA\u5403\u4E00\u7897\u7D20\u9762\uFF0C\u4E0B\u5348\u5230\u5BD2\u5C71\u5BFA\u4E0E\u67AB\u6865\u3002\u7B2C\u4E09\u5929\u82CF\u5DDE\u535A\u7269\u9986\u8981\u63D0\u524D\u9884\u7EA6\uFF0C\u8D1D\u807F\u94ED\u7684\u767D\u5899\u548C\u7247\u77F3\u5047\u5C71\u503C\u5F97\u770B\u4E24\u5C0F\u65F6\uFF0C\u51FA\u95E8\u4E0D\u8FDC\u5C31\u662F\u72EE\u5B50\u6797\uFF0C\u4E0B\u5348\u5341\u5168\u8857\u5403\u9762\u559D\u5496\u5561\uFF0C\u508D\u665A\u53BB\u7F51\u5E08\u56ED\u3002\u6700\u540E\u4E00\u5929\u51FA\u57CE\u53BB\u540C\u91CC\uFF0C\u4E0A\u5348\u6C34\u5DF7\u4EBA\u5C11\uFF0C\u4E2D\u5348\u5403\u72B6\u5143\u8E44\uFF0C\u4E0B\u5348\u9000\u601D\u56ED\uFF0C\u508D\u665A\u8D70\u4E09\u6865\u3002\u56DB\u5929\u90FD\u4F4F\u53E4\u57CE\u533A\u540C\u4E00\u5BB6\uFF0C\u884C\u674E\u4E0D\u7528\u642C\u3002"
  },
  {
    id: "suzhou-garden-classic",
    title: "\u62D9\u653F\u56ED\uFF1A2 \u5C0F\u65F6\u8D70\u5B8C\u4E2D\u90E8\u82B1\u56ED",
    author: "\u56ED\u6797\u8BB2\u89E3\u5458\u963F\u6F84",
    meta: "\u82CF\u5DDE \xB7 \u62D9\u653F\u56ED \xB7 \u56ED\u6797",
    city: "\u82CF\u5DDE",
    caption: "\u5148\u770B\u8FDC\u9999\u5802\uFF0C\u518D\u8D70\u5C0F\u98DE\u8679",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u7EA6 2 \u516C\u91CC \xB7 \u5EFA\u8BAE\u4E0A\u5348",
    img: SZ.zhuozhengyuan,
    likes: 1200,
    comments: 3,
    intro: "\u62D9\u653F\u56ED\u4E0D\u7528\u5168\u901B\uFF0C\u4E2D\u90E8\u82B1\u56ED\u7684\u8FDC\u9999\u5802\u3001\u5C0F\u98DE\u8679\u3001\u89C1\u5C71\u697C\u987A\u7740\u8D70\u4E00\u5708\uFF0C\u4E24\u4E2A\u5C0F\u65F6\u5C31\u628A\u7CBE\u534E\u770B\u5B8C\u4E86\u3002",
    body: "\u516B\u70B9\u534A\u524D\u5165\u56ED\uFF0C\u5148\u5728\u8FDC\u9999\u5802\u524D\u505C\u4E00\u4F1A\u513F\uFF0C\u6C34\u9762\u548C\u4EAD\u53F0\u7684\u5C42\u6B21\u5C31\u51FA\u6765\u4E86\u3002\u6CBF\u66F2\u5ECA\u8D70\u5230\u5C0F\u98DE\u8679\uFF0C\u5ECA\u6865\u7684\u5012\u5F71\u6E05\u6668\u6700\u6E05\u695A\u3002\u8FC7\u6865\u540E\u6CBF\u6CB3\u5F80\u89C1\u5C71\u697C\u8D70\uFF0C\u4E0D\u7528\u56DE\u5934\uFF0C\u4ECE\u4E1C\u56ED\u51FA\u53E3\u51FA\u53BB\u63A5\u5E73\u6C5F\u8DEF\u6B63\u597D\u3002",
    routes: [
      { tag: "01", title: "\u8FDC\u9999\u5802 \xB7 \u770B\u6C34\u9762", desc: "\u4E2D\u90E8\u82B1\u56ED\u4E3B\u5385\uFF0C\u5148\u7AD9\u5B9A\u770B\u5168\u666F" },
      { tag: "02", title: "\u5C0F\u98DE\u8679 \xB7 \u5ECA\u6865\u5012\u5F71", desc: "\u6E05\u6668\u5149\u7EBF\u659C\uFF0C\u6865\u4E0A\u4EBA\u6700\u5C11" },
      { tag: "03", title: "\u89C1\u5C71\u697C \xB7 \u6CBF\u6CB3\u5C0F\u5F84", desc: "\u987A\u7740\u6C34\u8FB9\u8D70\uFF0C\u4E0D\u6298\u8FD4" }
    ]
  },
  {
    id: "suzhou-garden-family",
    title: "\u5E26\u7238\u5988\u901B\u62D9\u653F\u56ED\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
    author: "\u963F\u5C9A",
    meta: "\u82CF\u5DDE \xB7 \u62D9\u653F\u56ED \xB7 \u4EB2\u5B50",
    city: "\u82CF\u5DDE",
    caption: "\u4ECE\u4E1C\u56ED\u8FDB\uFF0C\u5C11\u8D70\u4E00\u534A\u56DE\u5934\u8DEF",
    routeNote: "\u534A\u65E5 \xB7 \u63A5\u9A73\u4E3A\u4E3B \xB7 \u9002\u5408\u5E26\u8001\u4EBA",
    img: SZ.suzhou,
    likes: 860,
    comments: 3,
    intro: "\u5E26\u7238\u5988\u522B\u786C\u8D70\u5168\u7A0B\u3002\u4ECE\u4E1C\u56ED\u8FDB\uFF0C\u53EA\u8D70\u4E2D\u90E8\u82B1\u56ED\uFF0C\u518D\u53BB\u677E\u9E64\u697C\u5403\u5348\u996D\uFF0C\u4E0B\u5348\u5E73\u6C5F\u8DEF\u8D70\u4E00\u6BB5\u5C31\u6298\u8FD4\u3002",
    body: "\u4E1C\u56ED\u5165\u53E3\u4EBA\u5C11\uFF0C\u8FDB\u53BB\u5148\u5230\u5170\u96EA\u5802\u5750\u4E00\u4F1A\u513F\u3002\u4E2D\u90E8\u82B1\u56ED\u53EA\u6311\u8FDC\u9999\u5802\u548C\u5C0F\u98DE\u8679\u4E24\u5904\uFF0C\u522B\u5F80\u5047\u5C71\u91CC\u94BB\u3002\u4E2D\u5348\u4ECE\u4E1C\u56ED\u51FA\u53E3\u6253\u8F66\u53BB\u89C2\u524D\u8857\uFF0C\u677E\u9E64\u697C\u5341\u4E00\u70B9\u534A\u524D\u5230\u8FD8\u80FD\u5750\u4E0A\u9760\u7A97\u7684\u4F4D\u5B50\u3002\u4E0B\u5348\u5E73\u6C5F\u8DEF\u4ECE\u767D\u5854\u4E1C\u8DEF\u8D70\u5230\u9752\u77F3\u6865\u5C31\u6298\u8FD4\uFF0C\u77F3\u677F\u8DEF\u5E73\u6574\uFF0C\u7D2F\u4E86\u968F\u65F6\u6709\u8336\u9986\u5750\u3002",
    routes: [
      { tag: "01", title: "\u4E1C\u56ED\u5165\u53E3 \u2192 \u5170\u96EA\u5802", desc: "\u4EBA\u5C11\uFF0C\u5148\u5750\u4E0B\u6B47\u4E00\u6B47" },
      { tag: "02", title: "\u677E\u9E64\u697C \xB7 \u5348\u9910", desc: "\u5341\u4E00\u70B9\u534A\u524D\u5230\uFF0C\u9760\u7A97\u770B\u89C2\u524D\u8857" },
      { tag: "03", title: "\u5E73\u6C5F\u8DEF \xB7 \u53EA\u8D70\u4E00\u6BB5", desc: "\u767D\u5854\u4E1C\u8DEF\u5230\u9752\u77F3\u6865\uFF0C\u968F\u65F6\u6298\u8FD4" }
    ]
  },
  {
    id: "suzhou-garden-photo",
    title: "\u62D9\u653F\u56ED\u62CD\u7167\uFF1A3 \u4E2A\u6E05\u6668\u4E0D\u6392\u961F\u7684\u673A\u4F4D",
    author: "\u6444\u5F71\u5C0F\u6EE1",
    meta: "\u82CF\u5DDE \xB7 \u62D9\u653F\u56ED \xB7 \u6444\u5F71",
    city: "\u82CF\u5DDE",
    caption: "\u5C0F\u98DE\u8679\u7684\u5012\u5F71\u8981\u8D76\u5728\u516B\u70B9\u524D",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u6E05\u6668 \xB7 \u62CD\u7167\u4E3A\u4E3B",
    img: SZ.suzhou,
    likes: 1680,
    comments: 3,
    intro: "\u62D9\u653F\u56ED\u4E09\u4E2A\u6700\u597D\u62CD\u7684\u673A\u4F4D\u90FD\u5728\u4E2D\u90E8\u82B1\u56ED\uFF0C\u516B\u70B9\u524D\u4EBA\u5C11\u6C34\u9759\uFF0C\u5012\u5F71\u4E0D\u4F1A\u88AB\u6E38\u8239\u6253\u6563\u3002",
    body: "\u7B2C\u4E00\u4E2A\u673A\u4F4D\u662F\u5C0F\u98DE\u8679\u6865\u5934\uFF0C\u7528\u4F4E\u89D2\u5EA6\u8D34\u8FD1\u6C34\u9762\uFF0C\u5ECA\u6865\u548C\u5012\u5F71\u80FD\u5B8C\u6574\u6536\u8FDB\u6765\u3002\u7B2C\u4E8C\u4E2A\u662F\u8FDC\u9999\u5802\u524D\u7684\u77F3\u5CB8\uFF0C\u7AD9\u5728\u6811\u5F71\u91CC\u62CD\u5BF9\u5CB8\u7684\u4EAD\u5B50\uFF0C\u5149\u6BD4\u521A\u597D\u3002\u7B2C\u4E09\u4E2A\u5728\u89C1\u5C71\u697C\u4FA7\u9762\uFF0C\u6E05\u6668\u7684\u4FA7\u5149\u6253\u5728\u7C89\u5899\u4E0A\uFF0C\u4EBA\u7AD9\u5728\u5ECA\u4E0B\u5C31\u6709\u5C42\u6B21\u3002\u4E09\u4E2A\u70B9\u90FD\u5728\u4E00\u6761\u7EBF\u4E0A\uFF0C\u4E0D\u7528\u6765\u56DE\u8DD1\u3002",
    routes: [
      { tag: "01", title: "\u5C0F\u98DE\u8679\u6865\u5934", desc: "\u4F4E\u89D2\u5EA6\u62CD\u5ECA\u6865\u5012\u5F71\uFF0C\u516B\u70B9\u524D\u6700\u597D" },
      { tag: "02", title: "\u8FDC\u9999\u5802\u77F3\u5CB8", desc: "\u6811\u5F71\u91CC\u62CD\u5BF9\u5CB8\u4EAD\u53F0" },
      { tag: "03", title: "\u89C1\u5C71\u697C\u4FA7\u9762", desc: "\u4FA7\u5149\u6253\u5728\u767D\u5899\uFF0C\u4EBA\u7AD9\u5ECA\u4E0B" }
    ]
  },
  {
    id: "liuyuan-slow",
    title: "\u7559\u56ED\uFF1A\u4ECE\u82B1\u7A97\u8D70\u5230\u51A0\u4E91\u5CF0",
    author: "\u7A97\u8FB9\u7684\u732B",
    meta: "\u82CF\u5DDE \xB7 \u7559\u56ED \xB7 \u56ED\u6797",
    city: "\u82CF\u5DDE",
    caption: "\u4E00\u6247\u7A97\u5C31\u662F\u4E00\u5E45\u753B",
    routeNote: "2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5E73\u7F13 \xB7 \u9002\u5408\u4E0A\u5348",
    img: SZ.liuyuan,
    likes: 980,
    comments: 3,
    intro: "\u7559\u56ED\u4E0D\u5927\uFF0C\u80DC\u5728\u7EC6\u8282\u3002\u4ECE\u4E1C\u56ED\u7684\u6F0F\u7A97\u957F\u5ECA\u8FDB\u53BB\uFF0C\u4E00\u8DEF\u8D70\u5230\u4E2D\u90E8\u7684\u51A0\u4E91\u5CF0\uFF0C\u4E24\u5C0F\u65F6\u521A\u597D\u3002",
    body: "\u8FDB\u95E8\u5148\u8D70\u4E1C\u56ED\uFF0C\u6F0F\u7A97\u6BCF\u4E00\u6247\u6846\u51FA\u6765\u7684\u666F\u90FD\u4E0D\u4E00\u6837\uFF0C\u6162\u6162\u770B\u522B\u6025\u7740\u8D76\u8DEF\u3002\u8F6C\u5230\u4E2D\u90E8\uFF0C\u51A0\u4E91\u5CF0\u662F\u592A\u6E56\u77F3\u540D\u5CF0\uFF0C\u6B63\u9762\u548C\u4FA7\u9762\u5404\u770B\u4E00\u6B21\u3002\u518D\u5F80\u5317\u5230\u6960\u6728\u6BBF\uFF0C\u6BBF\u91CC\u51C9\uFF0C\u9002\u5408\u5750\u4E0B\u6B47\u811A\u3002\u51FA\u56ED\u524D\u53EF\u4EE5\u7ED5\u56DE\u6DB5\u78A7\u5C71\u623F\u770B\u6C34\u9762\u3002",
    routes: [
      { tag: "01", title: "\u4E1C\u56ED \xB7 \u6F0F\u7A97\u957F\u5ECA", desc: "\u6BCF\u6247\u7A97\u6846\u4E00\u5E45\u753B\uFF0C\u6162\u6162\u770B" },
      { tag: "02", title: "\u4E2D\u90E8 \xB7 \u51A0\u4E91\u5CF0", desc: "\u6B63\u9762\u4FA7\u9762\u5404\u770B\u4E00\u6B21" },
      { tag: "03", title: "\u6960\u6728\u6BBF \xB7 \u6B47\u811A", desc: "\u6BBF\u5185\u51C9\u5FEB\uFF0C\u51FA\u53E3\u5C31\u5728\u9644\u8FD1" }
    ]
  },
  {
    id: "liuyuan-family",
    title: "\u5E26\u7238\u5988\u901B\u7559\u56ED\uFF1A\u4E00\u6761\u5E73\u8DEF\u8D70\u5B8C",
    author: "\u963F\u5C9A",
    meta: "\u82CF\u5DDE \xB7 \u7559\u56ED \xB7 \u4EB2\u5B50",
    city: "\u82CF\u5DDE",
    caption: "\u4ECE\u4E1C\u56ED\u8FDB\uFF0C\u8D70\u5230\u51A0\u4E91\u5CF0\u5C31\u6298\u8FD4",
    routeNote: "\u534A\u65E5 \xB7 \u5E73\u8DEF\u4E3A\u4E3B \xB7 \u9002\u5408\u5E26\u8001\u4EBA",
    img: SZ.suzhou,
    likes: 740,
    comments: 3,
    intro: "\u7559\u56ED\u7684\u8DEF\u6BD4\u62D9\u653F\u56ED\u5E73\uFF0C\u5E26\u8001\u4EBA\u53EF\u4EE5\u4ECE\u4E1C\u56ED\u5165\u53E3\u8FDB\uFF0C\u8D70\u5230\u51A0\u4E91\u5CF0\u518D\u6298\u8FD4\uFF0C\u4E0D\u7528\u628A\u540E\u56ED\u8D70\u904D\u3002",
    body: "\u4E1C\u56ED\u5165\u53E3\u662F\u7F13\u5761\uFF0C\u57FA\u672C\u6CA1\u6709\u53F0\u9636\u3002\u8D70\u5230\u51A0\u4E91\u5CF0\u8FD9\u6BB5\u6700\u503C\u5F97\u770B\uFF0C\u4E2D\u9014\u5728\u6DB5\u78A7\u5C71\u623F\u524D\u7684\u77F3\u51F3\u5750\u4E00\u4F1A\u513F\u3002\u4E2D\u5348\u4ECE\u7559\u56ED\u51FA\u95E8\u6253\u8F66\u5341\u5206\u949F\uFF0C\u5230\u897F\u56ED\u5BFA\u5403\u4E00\u7897\u7D20\u9762\uFF0C\u5BFA\u91CC\u8FD8\u6709\u9E3D\u5B50\uFF0C\u8001\u4EBA\u559C\u6B22\u3002\u4E0B\u5348\u5982\u679C\u8FD8\u6709\u529B\u6C14\uFF0C\u518D\u8D70\u5BD2\u5C71\u5BFA\uFF0C\u4E0D\u60F3\u8D70\u5C31\u76F4\u63A5\u56DE\u9152\u5E97\u5348\u4F11\u3002",
    routes: [
      { tag: "01", title: "\u4E1C\u56ED\u5165\u53E3 \u2192 \u51A0\u4E91\u5CF0", desc: "\u7F13\u5761\u5E73\u8DEF\uFF0C\u4E2D\u9014\u968F\u65F6\u5750" },
      { tag: "02", title: "\u897F\u56ED\u5BFA \xB7 \u7D20\u9762", desc: "\u5BFA\u91CC\u5403\u9762\uFF0C\u987A\u624B\u5582\u9E3D\u5B50" },
      { tag: "03", title: "\u5BD2\u5C71\u5BFA \xB7 \u53EF\u9009", desc: "\u7D2F\u4E86\u5C31\u56DE\u9152\u5E97\uFF0C\u4E0D\u52C9\u5F3A" }
    ]
  },
  {
    id: "liuyuan-tea",
    title: "\u7559\u56ED\u5230\u897F\u56ED\u5BFA\uFF1A\u534A\u65E5\u8336\u4E0E\u7D20\u9762",
    author: "\u8336\u5C71\u5BA2",
    meta: "\u82CF\u5DDE \xB7 \u7559\u56ED \xB7 \u6162\u7EBF",
    city: "\u82CF\u5DDE",
    caption: "\u56ED\u6797\u51FA\u6765\uFF0C\u8D70\u5341\u5206\u949F\u5C31\u662F\u897F\u56ED\u5BFA",
    routeNote: "\u534A\u65E5 \xB7 \u7559\u56ED + \u897F\u56ED\u5BFA \xB7 \u5348\u9910\u7D20\u9762",
    img: SZ.xiyuan,
    likes: 620,
    comments: 3,
    intro: "\u4E0A\u5348\u901B\u7559\u56ED\uFF0C\u51FA\u95E8\u8D70\u5341\u5206\u949F\u5230\u897F\u56ED\u5BFA\uFF0C\u5403\u4E00\u7897\u7D20\u9762\uFF0C\u518D\u5230\u5BFA\u91CC\u559D\u8336\uFF0C\u534A\u65E5\u521A\u521A\u597D\u3002",
    body: "\u7559\u56ED\u901B\u4E00\u4E2A\u534A\u5C0F\u65F6\u5C31\u591F\uFF0C\u5341\u4E00\u70B9\u51FA\u95E8\u5F80\u897F\u56ED\u5BFA\u8D70\uFF0C\u6CBF\u9014\u68A7\u6850\u6811\u5F88\u5BC6\u3002\u897F\u56ED\u5BFA\u7684\u7D20\u9762\u5341\u4E00\u70B9\u534A\u5F00\u5356\uFF0C\u89C2\u97F3\u9762\u6700\u53D7\u6B22\u8FCE\uFF0C\u52A0\u4E00\u4EFD\u7D20\u9E21\u3002\u5403\u5B8C\u5728\u5BFA\u91CC\u540E\u9662\u5750\u4E00\u4F1A\u513F\uFF0C\u542C\u949F\u58F0\uFF0C\u6BD4\u5728\u666F\u533A\u91CC\u6324\u8212\u670D\u5F97\u591A\u3002\u4E0B\u5348\u8FD8\u6709\u529B\u6C14\u5C31\u987A\u8DEF\u53BB\u5BD2\u5C71\u5BFA\uFF0C\u4E0D\u60F3\u8D70\u5C31\u56DE\u53E4\u57CE\u533A\u3002",
    routes: [
      { tag: "01", title: "\u7559\u56ED \xB7 \u4E0A\u5348\u4E00\u5C0F\u65F6\u534A", desc: "\u4E1C\u56ED\u6F0F\u7A97\u5230\u51A0\u4E91\u5CF0" },
      { tag: "02", title: "\u897F\u56ED\u5BFA \xB7 \u4E00\u7897\u7D20\u9762", desc: "\u5341\u4E00\u70B9\u534A\u5F00\u5356\uFF0C\u89C2\u97F3\u9762\u6700\u7A33" },
      { tag: "03", title: "\u5BFA\u91CC\u540E\u9662\u559D\u8336", desc: "\u542C\u949F\u58F0\uFF0C\u5750\u534A\u5C0F\u65F6\u518D\u8D70" }
    ]
  }
];
var SUZHOU_SPOT_PAGES = {
  zhuozhengyuan: {
    id: "zhuozhengyuan",
    name: "\u62D9\u653F\u56ED",
    cityId: "suzhou",
    cityName: "\u82CF\u5DDE",
    hero: SZ.zhuozhengyuan,
    heading: "\u62D9\u653F\u56ED\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 136 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "suzhou-garden-classic",
        title: "\u62D9\u653F\u56ED\uFF1A2 \u5C0F\u65F6\u8D70\u5B8C\u4E2D\u90E8\u82B1\u56ED",
        meta: "\u56ED\u6797\u8BB2\u89E3\u5458\u963F\u6F84 \xB7 \u6536\u85CF 1.2k \xB7 2 \u5C0F\u65F6",
        img: SZ.zhuozhengyuan,
        stops: [
          { name: "\u8FDC\u9999\u5802", mins: 45, desc: "\u4E2D\u90E8\u82B1\u56ED\u4E3B\u5385\uFF0C\u5148\u5728\u8FD9\u91CC\u770B\u5168\u666F", img: SZ.zhuozhengyuan },
          { name: "\u5C0F\u98DE\u8679", mins: 40, desc: "\u5ECA\u6865\u5012\u5F71\u6700\u597D\u770B\uFF0C\u6E05\u6668\u4EBA\u6700\u5C11", img: SZ.suzhou },
          { name: "\u89C1\u5C71\u697C", mins: 35, desc: "\u4ECE\u6C34\u8FB9\u5C0F\u5F84\u7ED5\u8FC7\u53BB\uFF0C\u4E0D\u7528\u56DE\u5934", img: SZ.zhuozhengyuan }
        ]
      },
      {
        guideId: "suzhou-garden-family",
        title: "\u5E26\u7238\u5988\u901B\u62D9\u653F\u56ED\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 860 \xB7 \u534A\u65E5",
        img: SZ.suzhou,
        covers: ["songhelou", "pingjiang"],
        stops: [
          { name: "\u4E1C\u56ED\u5165\u53E3 \xB7 \u5170\u96EA\u5802", mins: 50, desc: "\u4EBA\u5C11\uFF0C\u5148\u5750\u4E0B\u6B47\u4E00\u6B47", img: SZ.suzhou },
          { name: "\u677E\u9E64\u697C \xB7 \u5348\u9910", mins: 70, desc: "\u5341\u4E00\u70B9\u534A\u524D\u5230\uFF0C\u9760\u7A97\u770B\u89C2\u524D\u8857", img: SZ.food },
          { name: "\u5E73\u6C5F\u8DEF \xB7 \u53EA\u8D70\u4E00\u6BB5", mins: 80, desc: "\u767D\u5854\u4E1C\u8DEF\u5230\u9752\u77F3\u6865\uFF0C\u968F\u65F6\u6298\u8FD4", img: SZ.pingjiang }
        ]
      },
      {
        guideId: "suzhou-garden-photo",
        title: "\u62D9\u653F\u56ED\u62CD\u7167\uFF1A3 \u4E2A\u6E05\u6668\u4E0D\u6392\u961F\u7684\u673A\u4F4D",
        meta: "\u6444\u5F71\u5C0F\u6EE1 \xB7 \u6536\u85CF 1.7k \xB7 \u6444\u5F71",
        img: SZ.suzhou,
        planable: false,
        stops: [
          { name: "\u5C0F\u98DE\u8679\u6865\u5934", mins: 40, desc: "\u4F4E\u89D2\u5EA6\u62CD\u5ECA\u6865\u5012\u5F71\uFF0C\u516B\u70B9\u524D\u6700\u597D", img: SZ.suzhou },
          { name: "\u8FDC\u9999\u5802\u77F3\u5CB8", mins: 40, desc: "\u6811\u5F71\u91CC\u62CD\u5BF9\u5CB8\u4EAD\u53F0", img: SZ.zhuozhengyuan },
          { name: "\u89C1\u5C71\u697C\u4FA7\u9762", mins: 40, desc: "\u4FA7\u5149\u6253\u5728\u767D\u5899\uFF0C\u4EBA\u7AD9\u5ECA\u4E0B", img: SZ.suzhou }
        ]
      }
    ]
  },
  liuyuan: {
    id: "liuyuan",
    name: "\u7559\u56ED",
    cityId: "suzhou",
    cityName: "\u82CF\u5DDE",
    hero: SZ.liuyuan,
    heading: "\u7559\u56ED\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 84 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "liuyuan-slow",
        title: "\u7559\u56ED\uFF1A\u4ECE\u82B1\u7A97\u8D70\u5230\u51A0\u4E91\u5CF0",
        meta: "\u7A97\u8FB9\u7684\u732B \xB7 \u6536\u85CF 980 \xB7 2 \u5C0F\u65F6",
        img: SZ.liuyuan,
        stops: [
          { name: "\u4E1C\u56ED \xB7 \u6F0F\u7A97\u957F\u5ECA", mins: 45, desc: "\u6BCF\u6247\u7A97\u6846\u4E00\u5E45\u753B\uFF0C\u6162\u6162\u770B", img: SZ.liuyuan },
          { name: "\u51A0\u4E91\u5CF0", mins: 35, desc: "\u592A\u6E56\u77F3\u540D\u5CF0\uFF0C\u6B63\u9762\u4FA7\u9762\u5404\u770B\u4E00\u6B21", img: SZ.zhuozhengyuan },
          { name: "\u6960\u6728\u6BBF", mins: 30, desc: "\u6BBF\u5185\u51C9\u5FEB\uFF0C\u5750\u4E0B\u6B47\u811A", img: SZ.liuyuan }
        ]
      },
      {
        guideId: "liuyuan-family",
        title: "\u5E26\u7238\u5988\u901B\u7559\u56ED\uFF1A\u4E00\u6761\u5E73\u8DEF\u8D70\u5B8C",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 740 \xB7 \u534A\u65E5",
        img: SZ.suzhou,
        covers: ["xiyuan"],
        stops: [
          { name: "\u4E1C\u56ED\u5165\u53E3 \u2192 \u51A0\u4E91\u5CF0", mins: 80, desc: "\u7F13\u5761\u5E73\u8DEF\uFF0C\u4E2D\u9014\u968F\u65F6\u5750", img: SZ.liuyuan },
          { name: "\u897F\u56ED\u5BFA \xB7 \u7D20\u9762", mins: 70, desc: "\u5BFA\u91CC\u5403\u9762\uFF0C\u987A\u624B\u5582\u9E3D\u5B50", img: SZ.xiyuan },
          { name: "\u5BD2\u5C71\u5BFA \xB7 \u53EF\u9009", mins: 60, desc: "\u7D2F\u4E86\u5C31\u56DE\u9152\u5E97\uFF0C\u4E0D\u52C9\u5F3A", img: SZ.hanshan }
        ]
      },
      {
        guideId: "liuyuan-tea",
        title: "\u7559\u56ED\u5230\u897F\u56ED\u5BFA\uFF1A\u534A\u65E5\u8336\u4E0E\u7D20\u9762",
        meta: "\u8336\u5C71\u5BA2 \xB7 \u6536\u85CF 620 \xB7 \u534A\u65E5",
        img: SZ.xiyuan,
        covers: ["xiyuan", "hanshan"],
        stops: [
          { name: "\u7559\u56ED", mins: 90, desc: "\u4E1C\u56ED\u6F0F\u7A97\u5230\u51A0\u4E91\u5CF0", img: SZ.liuyuan },
          { name: "\u897F\u56ED\u5BFA \xB7 \u4E00\u7897\u7D20\u9762", mins: 70, desc: "\u5341\u4E00\u70B9\u534A\u5F00\u5356\uFF0C\u89C2\u97F3\u9762\u6700\u7A33", img: SZ.xiyuan },
          { name: "\u5BD2\u5C71\u5BFA", mins: 60, desc: "\u4E0B\u5348\u987A\u8DEF\u770B\u67AB\u6865\u591C\u6CCA\u5904", img: SZ.hanshan }
        ]
      }
    ]
  }
};
var COMMENTS2 = {
  "suzhou-4d": [
    { id: "sz4-c1", avatar: "\u6F84", name: "\u56ED\u6797\u91CC\u7684\u963F\u6F84", meta: "12\u67088\u65E5 \xB7 \u82CF\u5DDE\u672C\u5730", text: "\u6309\u8FD9\u4E2A\u8D70\u771F\u7684\u4E0D\u7D2F\uFF0C\u7B2C\u4E8C\u5929\u5728\u7559\u56ED\u7684\u82B1\u7A97\u8FB9\u7AD9\u4E86\u5F88\u4E45\uFF0C\u6BD4\u8D76\u4E09\u4E2A\u56ED\u6797\u8212\u670D\u3002" },
    { id: "sz4-c2", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67087\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u82CF\u5DDE\u535A\u7269\u9986\u4E00\u5B9A\u8981\u63D0\u524D\u7EA6\uFF0C\u65E9\u4E0A\u4E5D\u70B9\u90A3\u573A\u4EBA\u6700\u5C11\u3002" },
    { id: "sz4-c3", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67086\u65E5 \xB7 \u7F8E\u98DF", text: "\u677E\u9E64\u697C\u7684\u677E\u9F20\u9CDC\u9C7C\u522B\u9519\u8FC7\uFF0C\u5341\u4E00\u70B9\u534A\u524D\u5230\u4E0D\u7528\u6392\u961F\u3002" }
  ],
  "suzhou-garden-classic": [
    { id: "szgc-c1", avatar: "\u6F84", name: "\u56ED\u6797\u91CC\u7684\u963F\u6F84", meta: "12\u67088\u65E5 \xB7 \u82CF\u5DDE\u672C\u5730", text: "\u5C0F\u98DE\u8679\u7684\u5012\u5F71\u786E\u5B9E\u8981\u8D81\u65E9\uFF0C\u5341\u70B9\u4EE5\u540E\u6E38\u8239\u4E00\u6765\u5C31\u6563\u4E86\u3002" },
    { id: "szgc-c2", avatar: "\u732B", name: "\u7A97\u8FB9\u7684\u732B", meta: "12\u67085\u65E5 \xB7 \u6444\u5F71", text: "\u8FDC\u9999\u5802\u524D\u90A3\u5757\u77F3\u5CB8\u62CD\u5168\u666F\u5F88\u7A33\uFF0C\u4EBA\u7AD9\u5F97\u9AD8\u4E00\u70B9\u66F4\u597D\u3002" },
    { id: "szgc-c3", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67083\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u5168\u7A0B\u4E24\u5C0F\u65F6\u6CA1\u8D70\u56DE\u5934\u8DEF\uFF0C\u8001\u4EBA\u4E5F\u80FD\u8DDF\u4E0B\u6765\u3002" }
  ],
  "suzhou-garden-family": [
    { id: "szgf-c1", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67087\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u4E1C\u56ED\u5165\u53E3\u771F\u7684\u4EBA\u5C11\uFF0C\u8FDB\u53BB\u5C31\u80FD\u5750\u4E0B\u6B47\u811A\u3002" },
    { id: "szgf-c2", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67085\u65E5 \xB7 \u7F8E\u98DF", text: "\u677E\u9E64\u697C\u9760\u7A97\u4F4D\u5B50\u5341\u4E00\u70B9\u534A\u524D\u8FD8\u6709\uFF0C\u4EB2\u6D4B\u3002" },
    { id: "szgf-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67082\u65E5 \xB7 \u53BB\u8FC7 3 \u6B21", text: "\u5E73\u6C5F\u8DEF\u53EA\u8D70\u4E00\u534A\u7684\u5B89\u6392\u5F88\u514B\u5236\uFF0C\u8001\u4EBA\u4E0B\u5348\u8FD8\u6709\u7CBE\u795E\u3002" }
  ],
  "suzhou-garden-photo": [
    { id: "szgp-c1", avatar: "\u6EE1", name: "\u6444\u5F71\u5C0F\u6EE1", meta: "12\u67088\u65E5 \xB7 \u6444\u5F71", text: "\u5C0F\u98DE\u8679\u4F4E\u89D2\u5EA6\u8D34\u6C34\u9762\uFF0C\u6865\u548C\u5012\u5F71\u80FD\u5B8C\u6574\u6536\u8FDB\u6765\u3002" },
    { id: "szgp-c2", avatar: "\u732B", name: "\u7A97\u8FB9\u7684\u732B", meta: "12\u67086\u65E5 \xB7 \u6444\u5F71", text: "\u89C1\u5C71\u697C\u4FA7\u5149\u6700\u597D\u770B\uFF0C\u767D\u5899\u4F1A\u53D8\u6210\u6696\u8272\u7684\u3002" },
    { id: "szgp-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67081\u65E5 \xB7 \u6444\u5F71", text: "\u4E09\u4E2A\u673A\u4F4D\u90FD\u5728\u4E00\u6761\u7EBF\u4E0A\uFF0C\u4E0D\u7528\u6765\u56DE\u8DD1\u3002" }
  ],
  "liuyuan-slow": [
    { id: "szls-c1", avatar: "\u732B", name: "\u7A97\u8FB9\u7684\u732B", meta: "12\u67087\u65E5 \xB7 \u6162\u8D70", text: "\u6F0F\u7A97\u957F\u5ECA\u6BCF\u4E00\u6247\u90FD\u4E0D\u4E00\u6837\uFF0C\u522B\u6025\u7740\u5F80\u5916\u8D70\u3002" },
    { id: "szls-c2", avatar: "\u6F84", name: "\u56ED\u6797\u91CC\u7684\u963F\u6F84", meta: "12\u67085\u65E5 \xB7 \u82CF\u5DDE\u672C\u5730", text: "\u51A0\u4E91\u5CF0\u6B63\u9762\u548C\u4FA7\u9762\u786E\u5B9E\u4E24\u79CD\u611F\u89C9\uFF0C\u503C\u5F97\u7ED5\u4E00\u5708\u3002" },
    { id: "szls-c3", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67083\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u6960\u6728\u6BBF\u91CC\u5F88\u51C9\u5FEB\uFF0C\u590F\u5929\u6765\u5750\u4E00\u4F1A\u513F\u5F88\u8212\u670D\u3002" }
  ],
  "liuyuan-family": [
    { id: "szlf-c1", avatar: "\u5C9A", name: "\u963F\u5C9A", meta: "12\u67088\u65E5 \xB7 \u5E26\u7238\u5988\u51FA\u884C", text: "\u5168\u7A0B\u5E73\u8DEF\uFF0C\u8001\u4EBA\u8D70\u4E0B\u6765\u4E00\u70B9\u4E0D\u7D2F\u3002" },
    { id: "szlf-c2", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67086\u65E5 \xB7 \u7F8E\u98DF", text: "\u897F\u56ED\u5BFA\u7684\u89C2\u97F3\u9762\u503C\u5F97\u4E13\u95E8\u8D70\u4E00\u8D9F\u3002" },
    { id: "szlf-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67082\u65E5 \xB7 \u5E26\u5A03", text: "\u5BFA\u91CC\u7684\u9E3D\u5B50\u5B69\u5B50\u5582\u4E86\u534A\u5C0F\u65F6\uFF0C\u6BD4\u901B\u666F\u70B9\u8FD8\u5F00\u5FC3\u3002" }
  ],
  "liuyuan-tea": [
    { id: "szlt-c1", avatar: "\u8336", name: "\u8336\u5C71\u5BA2", meta: "12\u67087\u65E5 \xB7 \u6162\u8D70", text: "\u7559\u56ED\u5230\u897F\u56ED\u5BFA\u8D70\u8DEF\u771F\u7684\u53EA\u8981\u5341\u5206\u949F\uFF0C\u4E00\u8DEF\u68A7\u6850\u3002" },
    { id: "szlt-c2", avatar: "\u7897", name: "\u9648\u4E00\u7897", meta: "12\u67084\u65E5 \xB7 \u7F8E\u98DF", text: "\u7D20\u9762\u5341\u4E00\u70B9\u534A\u5F00\u5356\uFF0C\u65E9\u70B9\u53BB\u6392\u961F\u8FD8\u80FD\u62A2\u5230\u7A97\u8FB9\u3002" },
    { id: "szlt-c3", avatar: "\u732B", name: "\u7A97\u8FB9\u7684\u732B", meta: "12\u67081\u65E5 \xB7 \u6444\u5F71", text: "\u5BFA\u91CC\u540E\u9662\u559D\u8336\u5F88\u5B89\u9759\uFF0C\u9002\u5408\u6536\u5C3E\u3002" }
  ]
};
var MY_GUIDES3 = [
  {
    id: "mine-sz-1",
    title: "\u82CF\u5DDE\u56DB\u65E5\uFF1A\u4ECE\u4E00\u5EA7\u56ED\u6797\u5F00\u59CB",
    status: "\u8349\u7A3F",
    meta: "\u6700\u540E\u7F16\u8F91 12\u67088\u65E5",
    stats: "",
    img: SZ.zhuozhengyuan
  }
];
var SEARCH_INDEX3 = [
  { id: "s-zhuozhengyuan", kind: "\u666F\u70B9", name: "\u62D9\u653F\u56ED", meta: "\u82CF\u5DDE \xB7 \u6C5F\u5357\u56ED\u6797\u4E4B\u9996 \xB7 \u5EFA\u8BAE 2 \u5C0F\u65F6", img: SZ.zhuozhengyuan, to: "/spot/zhuozhengyuan/guides" },
  { id: "s-liuyuan", kind: "\u666F\u70B9", name: "\u7559\u56ED", meta: "\u82CF\u5DDE \xB7 \u592A\u6E56\u77F3\u4E0E\u82B1\u7A97 \xB7 \u5EFA\u8BAE 1.5 \u5C0F\u65F6", img: SZ.liuyuan, to: "/spot/liuyuan/guides" },
  { id: "s-pingjiang", kind: "\u666F\u70B9", name: "\u5E73\u6C5F\u8DEF", meta: "\u82CF\u5DDE \xB7 \u6C34\u5DF7\u4E0E\u8BC4\u5F39 \xB7 \u6162\u8D70", img: SZ.pingjiang, to: "/city/suzhou" },
  { id: "g-sz4d", kind: "\u653B\u7565", name: "\u82CF\u5DDE4\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565", meta: "\u56ED\u6797\u91CC\u7684\u963F\u6F84 \xB7 4 \u5929 \xB7 \u6536\u85CF 1.5k", img: SZ.zhuozhengyuan, to: "/guides/suzhou-4d" }
];
var SUZHOU = {
  id: "suzhou",
  daysBase: DAYS_BASE3,
  daysWalk: [WALK_FIRST_DAY2, ...DAYS_BASE3.slice(1)],
  hotels: HOTELS2,
  hotelSwapped: HOTEL_SWAPPED2,
  crowdedSpots: {
    songhelou: {
      id: "songhelou",
      name: "\u677E\u9E64\u697C",
      crowd: 86,
      wait: "\u7EA6 35 \u5206\u949F",
      peak: "11:30\u201313:30",
      note: "\u5348\u9910\u9AD8\u5CF0\u65F6\u6BB5\u7B49\u4F4D\u660E\u663E\uFF0C\u5F53\u524D\u53D6\u53F7\u5DF2\u6392\u5230 35 \u5206\u949F\u4EE5\u540E\uFF0C\u524D\u5F80\u53EF\u80FD\u4F1A\u5F71\u54CD\u7528\u9910\u4F53\u9A8C\u3002"
    }
  },
  alternatives: {
    songhelou: [
      { id: "tongdexing", name: "\u540C\u5F97\u5174", crowd: 40, desc: "\u82CF\u5F0F\u6C64\u9762 \xB7 \u7116\u8089\u4E0E\u7206\u9C7C", meta: "\u4EBA\u6D41\u7EA6 40% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", img: SZ.food, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u677E\u9E64\u697C\u66FF\u6362\u4E3A\u540C\u5F97\u5174 \xB7 \u4EBA\u6D41\u7EA6 40% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", summary: "\u677E\u9E64\u697C \u2192 \u540C\u5F97\u5174 \xB7 \u907F\u5F00 86% \u5348\u9910\u9AD8\u5CF0" },
      { id: "yabao", name: "\u54D1\u5DF4\u751F\u714E", crowd: 34, desc: "\u73B0\u714E\u751F\u714E \xB7 \u4E00\u5BA2\u56DB\u53EA", meta: "\u4EBA\u6D41\u7EA6 34% \xB7 \u6B65\u884C\u7EA6 10 \u5206\u949F", img: SZ.zhuangyuan, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u677E\u9E64\u697C\u66FF\u6362\u4E3A\u54D1\u5DF4\u751F\u714E \xB7 \u4E0B\u5348\u5C31\u5728\u5E73\u6C5F\u8DEF\u901B \xB7 \u4EBA\u6D41\u7EA6 34%", summary: "\u677E\u9E64\u697C \u2192 \u54D1\u5DF4\u751F\u714E \xB7 \u5C11\u7B49\u4F4D\u7EA6 25 \u5206\u949F" }
    ]
  },
  crowdSpotId: "songhelou",
  kindText: KIND_TEXT2,
  planNote: PLAN_NOTE2,
  routeNote: ROUTE_NOTE2,
  chatOptions: CHAT_OPTIONS2,
  chatBefore: CHAT_BEFORE2,
  chatQuick: [
    { label: "\u6362\u4E00\u5BB6\u9152\u5E97", to: "hotel" },
    { label: "\u628A\u51FA\u53D1\u65F6\u95F4\u632A\u540E", to: "time" },
    { label: "\u591A\u7559 1 \u5C0F\u65F6\u4F11\u606F", to: "relax" },
    { label: "\u4E0A\u5348\u6709\u4E8B", to: "busy" }
  ],
  guides: GUIDES3,
  spotPages: SUZHOU_SPOT_PAGES,
  comments: COMMENTS2,
  myGuides: MY_GUIDES3,
  searchIndex: SEARCH_INDEX3,
  hotSearch: ["\u82CF\u5DDE", "\u62D9\u653F\u56ED", "\u5E73\u6C5F\u8DEF", "\u5C71\u5858\u8857"],
  coords: {
    zhuozhengyuan: { x: 18, y: 75, label: "right" },
    songhelou: { x: 40, y: 58, label: "right" },
    "songhelou->tongdexing": { x: 40, y: 58, label: "right" },
    "songhelou->yabao": { x: 40, y: 58, label: "right" },
    pingjiang: { x: 60, y: 42, label: "right" },
    shantang: { x: 82, y: 25, label: "right" },
    liuyuan: { x: 26, y: 38, label: "right" },
    xiyuan: { x: 47, y: 60, label: "right" },
    hanshan: { x: 68, y: 74, label: "left" },
    fengqiao: { x: 80, y: 52, label: "left" },
    "suzhou-museum": { x: 30, y: 64, label: "right" },
    shizilin: { x: 52, y: 36, label: "left" },
    shiquanjie: { x: 72, y: 60, label: "right" },
    wangshiyuan: { x: 86, y: 38, label: "left" },
    tongli: { x: 36, y: 14, label: "right" },
    zhuangyuan: { x: 56, y: 30, label: "right" },
    tuisiyuan: { x: 74, y: 18, label: "left" },
    sanqiao: { x: 88, y: 46, label: "left" },
    hotel: { x: 46, y: 90, label: "right" }
  },
  rules: {
    walkFirstDay: WALK_FIRST_DAY2
  },
  copy: {
    name: "\u82CF\u5DDE",
    tripTitle: (days) => `\u82CF\u5DDE \xB7 ${days}\u65E5\u6162\u6E38`,
    heroTitle: "\u82CF\u5DDE\uFF0C\u6162\u4E00\u70B9\u901B",
    heroSub: "\u4E00\u534A\u662F\u56ED\u6797\uFF0C\u4E00\u534A\u662F\u6C34\u5DF7",
    heroImg: IMG.zhuozhengyuan,
    heroAlt: "\u82CF\u5DDE\u56ED\u6797",
    cityCardImg: IMG.suzhou,
    currentSpotFallback: "\u62D9\u653F\u56ED",
    nextCard: { img: SZ.food, alt: "\u677E\u9E64\u697C", title: "\u677E\u9E64\u697C\u5348\u9910", sub: "\u8DDD\u62D9\u653F\u56ED\u6B65\u884C\u7EA6 12 \u5206\u949F", meta: "\u4E0B\u4E00\u7AD9 \xB7 12:30" },
    sheet: {
      sub: "\u7B2C 1 \u5929 \xB7 10:00\u201311:30 \xB7 \u8FDC\u9999\u5802 \u2192 \u5C0F\u98DE\u8679",
      spotPath: "/spot/zhuozhengyuan/guides",
      spotName: "\u62D9\u653F\u56ED",
      spotSub: "\u62D9\u653F\u56ED\u76F8\u5173\u7684 3 \u6761\u8DEF\u7EBF\u4E0E\u4F53\u9A8C",
      recordSub: "\u4FDD\u5B58\u5230\u4ECA\u5929\u7684\u62D9\u653F\u56ED\u6761\u76EE"
    },
    journalLine: "\u6700\u559C\u6B22\u7684\u8FD8\u662F\u5E73\u6C5F\u8DEF\u8FB9\u542C\u8BC4\u5F39\u7684\u90A3\u534A\u5C0F\u65F6\u3002",
    commentPlaceholder: "\u6BD4\u5982\uFF1A\u62D9\u653F\u56ED\u65E9\u4E0A\u516B\u70B9\u524D\u8FDB\uFF0C\u4EBA\u5C11\u5149\u7EBF\u4E5F\u597D\u3002",
    draft: {
      title: "\u82CF\u5DDE\u4E09\u65E5\uFF1A\u628A\u56ED\u6797\u7684\u6162\uFF0C\u8D70\u6210\u4E00\u6761\u7EBF",
      route: "\u62D9\u653F\u56ED \u2192 \u677E\u9E64\u697C \u2192 \u5E73\u6C5F\u8DEF \u2192 \u5C71\u5858\u8857",
      feeling: "\u6E05\u6668\u7684\u62D9\u653F\u56ED\u5F88\u5B89\u9759\uFF0C\u4ECE\u8FDC\u9999\u5802\u8D70\u5230\u5C0F\u98DE\u8679\u3002\u4E2D\u5348\u5728\u677E\u9E64\u697C\u5403\u4E86\u677E\u9F20\u9CDC\u9C7C\uFF0C\u4E0B\u5348\u6CBF\u5E73\u6C5F\u8DEF\u6162\u6162\u8D70\uFF0C\u508D\u665A\u53BB\u5C71\u5858\u770B\u706F\u3002\u7B2C\u4E8C\u5929\u5728\u7559\u56ED\u7684\u82B1\u7A97\u8FB9\u7AD9\u4E86\u5F88\u4E45\u3002"
    },
    planIntro: "\u4E00\u4EFD\u6162\u6E38\u82CF\u5DDE\u7684\u4E13\u5C5E\u8BA1\u5212",
    planHint: "\u9009\u51E0\u5929\u5C31\u53EA\u6392\u51E0\u5929\uFF08\u8FD9\u6761\u82CF\u5DDE\u7EBF\u8DEF\u6700\u957F 4 \u5929\uFF09\uFF0C\u5929\u6570\u4E0D\u540C\uFF0C\u884C\u7A0B\u548C\u52A9\u624B\u8BF4\u6CD5\u90FD\u4F1A\u8DDF\u7740\u53D8\u3002",
    assistantIntro: "\u6211\u60F3\u8C03\u6574\u8FD9\u8D9F\u82CF\u5DDE\u884C\u7A0B",
    meDuring: "\u82CF\u5DDE\u7B2C 1 \u5929 \xB7 \u6B63\u5728\u6E38\u89C8\u62D9\u653F\u56ED",
    meAfter: (dayLabel2) => `\u5B8C\u6210\u82CF\u5DDE${dayLabel2}\u65E5\u6162\u6E38 \xB7 \u7559\u4F4F\u6BCF\u4E00\u6B65`,
    publishMeta: "\u82CF\u5DDE \xB7 4 \u5929 \xB7 \u62D9\u653F\u56ED / \u7559\u56ED / \u5E73\u6C5F\u8DEF",
    myGuideMeta: "\u521A\u521A\u53D1\u5E03 \xB7 \u82CF\u5DDE \xB7 4 \u5929",
    crowdAnchorName: "\u677E\u9E64\u697C",
    homeDuringSub: "\u82CF\u5DDE \xB7 \u7B2C 1 \u5929"
  }
};

// ../web/src/data/chongqing.ts
var CQ = {
  hongyadong: "/img/hongyadong.jpg",
  qiansimen: "/img/qiansimen.jpg",
  chongqing: "/img/chongqing.jpg",
  jiefangbei: "/img/kuanzhai.jpg",
  peijie: "/img/chengdu-food.jpg",
  liziba: "/img/kuanzhai.jpg",
  erling: "/img/hefang-craft.jpg",
  ciqikou: "/img/hefang.jpg",
  ciqikouLunch: "/img/hefang-food.jpg",
  baigongguan: "/img/p_34719842.jpg",
  nanbin: "/img/qiantang.jpg",
  shancheng: "/img/hefang-a.jpg",
  huashi: "/img/hefang-food.jpg",
  huguang: "/img/lingyin-hall.jpg",
  suodao: "/img/chongqing.jpg",
  wulong: "/img/xixi.jpg",
  wulongLunch: "/img/hefang-food.jpg",
  xiannvshan: "/img/xixi-wide.jpg",
  food: "/img/chengdu-food.jpg",
  tea: "/img/hefang-a.jpg"
};
var DAYS_BASE4 = [
  {
    n: 1,
    label: "\u7B2C 1 \u5929",
    date: "12\u67085\u65E5",
    area: "\u6E1D\u4E2D\u534A\u5C9B \xB7 \u591C\u666F",
    summary: "\u4ECE\u89E3\u653E\u7891\u51FA\u53D1\uFF0C\u8D70\u4E00\u6761\u4F1A\u722C\u5761\u7684\u5C71\u57CE\u7EBF",
    route: "\u89E3\u653E\u7891 \u2192 \u73EE\u59D0\u8001\u706B\u9505\u5348\u9910 \u2192 \u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C \u2192 \u9E45\u5CAD\u4E8C\u5382",
    duration: "\u5168\u5929 + \u591C\u666F",
    spots: [
      { id: "jiefangbei", time: "09:30", name: "\u89E3\u653E\u7891", desc: "\u5C71\u57CE\u4E2D\u5FC3 \xB7 \u6B65\u884C\u8857\u4E0E\u8001\u5B57\u53F7", img: CQ.jiefangbei, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "peijie", time: "12:00", name: "\u73EE\u59D0\u8001\u706B\u9505\u5348\u9910", desc: "\u4E5D\u5BAB\u683C\u8001\u706B\u9505 \xB7 \u5EFA\u8BAE\u63D0\u524D\u53D6\u53F7", img: CQ.peijie, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "liziba", time: "14:30", name: "\u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C", desc: "2 \u53F7\u7EBF\u89C2\u666F\u5E73\u53F0 \xB7 \u7B49\u4E00\u8D9F\u7A7F\u697C", img: CQ.liziba, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "erling", time: "17:00", name: "\u9E45\u5CAD\u4E8C\u5382", desc: "\u8001\u5382\u623F\u6587\u521B\u56ED \xB7 \u508D\u665A\u770B\u4E24\u6C5F", img: CQ.erling, meta: "\u7EA6 2.5 \u5C0F\u65F6" }
    ]
  },
  {
    n: 2,
    label: "\u7B2C 2 \u5929",
    date: "12\u67086\u65E5",
    area: "\u78C1\u5668\u53E3 \xB7 \u6D2A\u5D16\u6D1E",
    summary: "\u4ECE\u5343\u5E74\u53E4\u9547\uFF0C\u8D70\u5230\u706F\u706B\u6700\u4EAE\u7684\u90A3\u7247\u6C5F\u5CB8",
    route: "\u78C1\u5668\u53E3\u53E4\u9547 \u2192 \u53E4\u9547\u9E21\u6742\u5348\u9910 \u2192 \u767D\u516C\u9986 \u2192 \u6D2A\u5D16\u6D1E\u591C\u666F \u2192 \u5343\u53AE\u95E8\u5927\u6865\u591C\u666F",
    duration: "\u5168\u5929 + \u591C\u6E38",
    spots: [
      { id: "ciqikou", time: "09:30", name: "\u78C1\u5668\u53E3\u53E4\u9547", desc: "\u9752\u77F3\u677F\u4E0E\u9648\u9EBB\u82B1 \xB7 \u4E0A\u5348\u4EBA\u5C11", img: CQ.ciqikou, meta: "\u7EA6 2.5 \u5C0F\u65F6" },
      { id: "ciqikou-lunch", time: "12:30", name: "\u53E4\u9547\u9E21\u6742\u5348\u9910", desc: "\u78C1\u5668\u53E3\u8001\u8857 \xB7 \u9178\u8FA3\u5F00\u80C3", img: CQ.ciqikouLunch, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "baigongguan", time: "14:30", name: "\u767D\u516C\u9986", desc: "\u6B4C\u4E50\u5C71\u9E93 \xB7 \u7EA2\u5CA9\u65E7\u5740", img: CQ.baigongguan, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "hongyadong", time: "18:30", name: "\u6D2A\u5D16\u6D1E\u591C\u666F", desc: "\u540A\u811A\u697C\u4EAE\u706F \xB7 \u4ECE 11 \u5C42\u5F80\u4E0B\u901B", img: CQ.hongyadong, meta: "\u591C\u95F4 \xB7 \u7EA6 1.5 \u5C0F\u65F6" },
      { id: "qiansimen", time: "20:30", name: "\u5343\u53AE\u95E8\u5927\u6865\u591C\u666F", desc: "\u6865\u4E0A\u770B\u4E24\u6C5F \xB7 \u56DE\u671B\u6D2A\u5D16\u6D1E", img: CQ.qiansimen, meta: "\u591C\u95F4 \xB7 \u7EA6 1 \u5C0F\u65F6" }
    ]
  },
  {
    n: 3,
    label: "\u7B2C 3 \u5929",
    date: "12\u67087\u65E5",
    area: "\u5C71\u57CE\u6B65\u9053 \xB7 \u957F\u6C5F\u7D22\u9053",
    summary: "\u722C\u5761\u4E0A\u574E\u3001\u5750\u7D22\u9053\u8FC7\u6C5F\uFF0C\u628A\u7ACB\u4F53\u57CE\u5E02\u8D70\u4E00\u904D",
    route: "\u5C71\u57CE\u6B65\u9053 \u2192 \u82B1\u5E02\u8C4C\u6742\u9762\u5348\u9910 \u2192 \u6E56\u5E7F\u4F1A\u9986 \u2192 \u957F\u6C5F\u7D22\u9053 \u2192 \u5357\u6EE8\u8DEF\u591C\u666F",
    duration: "\u5168\u5929 + \u591C\u666F",
    spots: [
      { id: "shancheng", time: "09:30", name: "\u5C71\u57CE\u6B65\u9053", desc: "\u8001\u57CE\u5899\u4E0E\u540A\u811A\u697C \xB7 \u4E00\u8DEF\u722C\u5761", img: CQ.shancheng, meta: "\u7EA6 2 \u5C0F\u65F6" },
      { id: "huashi", time: "12:00", name: "\u82B1\u5E02\u8C4C\u6742\u9762\u5348\u9910", desc: "\u91CD\u5E86\u5C0F\u9762 \xB7 \u5E72\u6E9C\u8C4C\u6742", img: CQ.huashi, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "huguang", time: "14:00", name: "\u6E56\u5E7F\u4F1A\u9986", desc: "\u9EC4\u5899\u9EDB\u74E6 \xB7 \u6E05\u4EE3\u79FB\u6C11\u5EFA\u7B51", img: CQ.huguang, meta: "\u7EA6 1.5 \u5C0F\u65F6" },
      { id: "suodao", time: "16:30", name: "\u957F\u6C5F\u7D22\u9053", desc: "\u8DE8\u6C5F\u7F06\u8F66 \xB7 \u5EFA\u8BAE\u63D0\u524D\u8D2D\u7968", img: CQ.suodao, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "nanbin", time: "18:30", name: "\u5357\u6EE8\u8DEF\u591C\u666F", desc: "\u6C5F\u5BF9\u5CB8\u770B\u6E1D\u4E2D\u706F\u706B", img: CQ.nanbin, meta: "\u591C\u95F4" }
    ]
  },
  {
    n: 4,
    label: "\u7B2C 4 \u5929",
    date: "12\u67088\u65E5",
    area: "\u6B66\u9686 \xB7 \u5929\u751F\u4E09\u6865",
    summary: "\u51FA\u57CE\u53BB\u5C71\u91CC\uFF0C\u8D70\u4E00\u5929\u5580\u65AF\u7279\u5730\u8C8C",
    route: "\u6B66\u9686\u5929\u751F\u4E09\u6865 \u2192 \u6B66\u9686\u519C\u5BB6\u83DC\u5348\u9910 \u2192 \u4ED9\u5973\u5C71\u8349\u539F",
    duration: "\u5168\u5929",
    spots: [
      { id: "wulong", time: "08:30", name: "\u6B66\u9686\u5929\u751F\u4E09\u6865", desc: "\u5929\u9F99\u6865 \xB7 \u9752\u9F99\u6865 \xB7 \u9ED1\u9F99\u6865", img: CQ.wulong, meta: "\u7EA6 3 \u5C0F\u65F6" },
      { id: "wulong-lunch", time: "13:00", name: "\u6B66\u9686\u519C\u5BB6\u83DC\u5348\u9910", desc: "\u7F8A\u8089\u6C64\u9505 \xB7 \u5C71\u91CC\u7684\u70ED\u4E4E\u5473", img: CQ.wulongLunch, meta: "\u7EA6 1 \u5C0F\u65F6" },
      { id: "xiannvshan", time: "15:00", name: "\u4ED9\u5973\u5C71\u8349\u539F", desc: "\u9AD8\u5C71\u8349\u539F \xB7 \u5C0F\u706B\u8F66\u4E0E\u6563\u6B65", img: CQ.xiannvshan, meta: "\u7EA6 2.5 \u5C0F\u65F6" }
    ]
  }
];
var WALK_FIRST_DAY3 = {
  ...DAYS_BASE4[0],
  summary: "\u89E3\u653E\u7891\u77ED\u7EBF \xB7 \u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u51CF\u5C11\u722C\u5761",
  route: "\u89E3\u653E\u7891 \u2192 \u73EE\u59D0\u8001\u706B\u9505\u5348\u9910 \u2192 \u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C \u2192 \u9E45\u5CAD\u4E8C\u5382",
  spots: [
    { id: "jiefangbei", time: "10:00", name: "\u89E3\u653E\u7891", desc: "\u5C71\u57CE\u4E2D\u5FC3 \xB7 \u6B65\u884C\u8857\u4E0E\u8001\u5B57\u53F7", img: CQ.jiefangbei, meta: "\u6B65\u884C\u7EA6 800 \u7C73" },
    { id: "peijie", time: "12:30", name: "\u73EE\u59D0\u8001\u706B\u9505\u5348\u9910", desc: "\u4E5D\u5BAB\u683C\u8001\u706B\u9505 \xB7 \u5EFA\u8BAE\u63D0\u524D\u53D6\u53F7", img: CQ.peijie, meta: "\u65F6\u95F4\u4E0D\u53D8" },
    { id: "liziba", time: "14:30", name: "\u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C", desc: "2 \u53F7\u7EBF\u89C2\u666F\u5E73\u53F0 \xB7 \u51CF\u5C11\u9014\u4E2D\u5F92\u6B65", img: CQ.liziba, meta: "1 \u5C0F\u65F6" },
    { id: "erling", time: "17:30", name: "\u9E45\u5CAD\u4E8C\u5382", desc: "\u8001\u5382\u623F\u6587\u521B\u56ED \xB7 \u508D\u665A\u770B\u4E24\u6C5F", img: CQ.erling, meta: "\u508D\u665A" }
  ]
};
var HOTELS3 = {
  \u8212\u9002\u578B: { name: "\u89E3\u653E\u7891 \xB7 \u6C5F\u666F\u9152\u5E97", desc: "\u6E1D\u4E2D\u534A\u5C9B \xB7 \u8D70\u5230\u89E3\u653E\u7891 5 \u5206\u949F", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5640/\u665A" },
  \u7ECF\u6D4E\u578B: { name: "\u4E24\u8DEF\u53E3\u5FEB\u6377\u9152\u5E97", desc: "\u5730\u94C1\u53E3 \xB7 \u5E72\u51C0\u591F\u7528", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5290/\u665A" },
  \u6C11\u5BBF: { name: "\u5357\u6EE8\u8DEF \xB7 \u6C5F\u666F\u6C11\u5BBF", desc: "\u6C5F\u5BF9\u5CB8 \xB7 \u9633\u53F0\u770B\u6E1D\u4E2D\u591C\u8272", meta: "\u542B\u65E9\u9910 \xB7 \u7EA6 \xA5420/\u665A" }
};
var HOTEL_SWAPPED3 = {
  name: "\u89E3\u653E\u7891\u6C5F\u666F\u9152\u5E97",
  desc: "\u6E1D\u4E2D\u534A\u5C9B \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u623F",
  meta: "\u542B\u65E9\u9910 \xB7 \u5DF2\u6309\u504F\u597D\u6362\u8FC7"
};
var KIND_TEXT3 = {
  walk: "\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761",
  relax: "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u89E3\u653E\u7891\u6C5F\u666F\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var PLAN_NOTE3 = {
  walk: "\u89E3\u653E\u7891\u77ED\u7EBF\u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761 \xB7 \u5348\u9910\u4E0D\u53D8",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u4ECE\u5348\u9910\u5F00\u59CB\uFF0C\u89E3\u653E\u7891\u632A\u5230\u4E0B\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u6210\u89E3\u653E\u7891\u6C5F\u666F\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E00\u7AD9"
};
var ROUTE_NOTE3 = {
  short: "\u89E3\u653E\u7891\u77ED\u7EBF \xB7 \u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761 \xB7 \u666F\u70B9\u63A5\u9A73",
  tea: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6",
  morning: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  idle: "\u8DEF\u7EBF\u4E3A\u5927\u81F4\u793A\u610F \xB7 \u70B9\u51FB\u7AD9\u70B9\u53EF\u67E5\u770B\u5F53\u5929\u5B89\u6392",
  walk: "\u89E3\u653E\u7891\u77ED\u7EBF \xB7 \u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761 \xB7 \u666F\u70B9\u63A5\u9A73",
  relax: "\u4E0B\u5348\u589E\u52A0 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F \xB7 \u540E\u51E0\u7AD9\u987A\u5EF6 1 \u5C0F\u65F6",
  busy: "\u4E0A\u5348\u7559\u7A7A \xB7 \u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348",
  hotel: "\u4F4F\u5BBF\u6362\u5230\u89E3\u653E\u7891 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F",
  cut: "\u5C11\u53BB 1 \u4E2A\u666F\u70B9 \xB7 \u884C\u7A0B\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u5C11\u4E86\u4E00\u4E2A\u70B9"
};
var plan3 = (id, title, lines, effect, cta, summary, kind, tag) => ({ id, tag, title, lines, effect, cta, summary, kind });
var CHAT_OPTIONS3 = {
  time: {
    intent: "\u6211\u60F3\u628A\u660E\u5929\u7684\u884C\u7A0B\u6539\u665A\u4E00\u70B9\u51FA\u53D1",
    reason: "\u6628\u5929\u592A\u7D2F\u4E86",
    ask: "\u597D\u7684\uFF0C\u60F3\u5148\u4E86\u89E3\u4E00\u4E0B\uFF1A\u662F\u56E0\u4E3A\u6628\u5929\u722C\u5761\u592A\u7D2F\uFF0C\u8FD8\u662F\u60F3\u591A\u7761\u4E00\u4F1A\u513F\uFF1F\u4E5F\u53EF\u4EE5\u544A\u8BC9\u6211\u5176\u4ED6\u539F\u56E0\u3002",
    chips: ["\u6628\u5929\u592A\u7D2F\u4E86", "\u60F3\u653E\u677E", "\u4E34\u65F6\u6709\u4E8B"],
    reply: "\u77E5\u9053\u4E86\uFF0C\u6628\u5929\u722C\u5761\u786E\u5B9E\u591A\u3002\u660E\u5929\u7684\u89E3\u653E\u7891\u6309\u4F60\u7684\u4F53\u529B\u6539\u6210\u77ED\u7EBF\uFF0C\u666F\u70B9\u4E4B\u95F4\u6253\u8F66\u63A5\u9A73\uFF0C\u73EE\u59D0\u706B\u9505\u548C\u9E45\u5CAD\u4E8C\u5382\u7684\u65F6\u95F4\u90FD\u4FDD\u6301\u4E0D\u53D8\u3002",
    plans: [
      plan3("A", "\u65B9\u6848 A \xB7 \u89E3\u653E\u7891\u77ED\u7EBF\uFF0B\u63A5\u9A73", ["\u89E3\u653E\u7891\u6B65\u884C 2 \u516C\u91CC \u2192 \u7EA6 800 \u7C73", "\u73EE\u59D0\u706B\u9505 12:30 \u4E0D\u53D8 \xB7 \u666F\u70B9\u4E4B\u95F4\u6253\u8F66\u63A5\u9A73", "\u674E\u5B50\u575D\u4E0E\u9E45\u5CAD\u4E8C\u5382\u4FDD\u7559\uFF0C\u51CF\u5C11\u722C\u5761"], "\u5F71\u54CD\uFF1A\u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761\uFF0C\u5348\u9910\u4E0E\u8FD4\u7A0B\u65F6\u95F4\u4E0D\u53D8", "\u786E\u8BA4\u5C11\u8D70\u8DEF\u65B9\u6848", "\u89E3\u653E\u7891\u77ED\u7EBF\u5C11\u722C\u7EA6 1.2 \u516C\u91CC\u5761 \xB7 \u5348\u9910\u4E0D\u53D8", "walk", "\u63A8\u8350"),
      plan3("B", "\u65B9\u6848 B \xB7 \u7F29\u51CF\u4E00\u4E2A\u666F\u70B9", ["\u4FDD\u7559\u706B\u9505\u548C\u9E45\u5CAD\u4E8C\u5382\uFF0C\u6539\u4E3A\u6C5F\u8FB9\u8336\u9986\u4F11\u606F 1 \u5C0F\u65F6", "\u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C\u53D6\u6D88\uFF0C\u4E0B\u5348\u66F4\u5BBD\u677E"], "\u5F71\u54CD\uFF1A\u5C11\u53BB 1 \u4E2A\u666F\u70B9\uFF0C\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F", "\u786E\u8BA4\u7F29\u51CF\u666F\u70B9", "\u5C11\u53BB\u300C\u674E\u5B50\u575D\u300D \xB7 \u4E0B\u5348\u7559\u51FA\u5B8C\u6574\u4F11\u606F\u65F6\u95F4", "cut")
    ]
  },
  relax: {
    intent: "\u4ECA\u5929\u60F3\u653E\u677E\u4E00\u70B9\uFF0C\u4E0D\u60F3\u8D76\u666F\u70B9",
    reason: "\u60F3\u591A\u5750\u4E00\u4F1A\u513F",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u662F\u60F3\u5C11\u722C\u70B9\u5761\uFF0C\u8FD8\u662F\u60F3\u7559\u51FA\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u559D\u7897\u8336\uFF1F",
    chips: ["\u60F3\u5C11\u8D70\u8DEF", "\u60F3\u559D\u8336\u4F11\u606F", "\u5E26\u8001\u4EBA\u6162\u4E00\u70B9"],
    reply: "\u597D\uFF0C\u4E0B\u5348\u7ED9\u4F60\u63D2 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u665A\u4E0A\u770B\u591C\u666F\u7684\u65F6\u95F4\u5F80\u540E\u632A\u4E00\u70B9\uFF0C\u4E0D\u7528\u8D76\u3002",
    plans: [
      plan3("A", "\u65B9\u6848 A \xB7 \u4E0B\u5348\u6C5F\u8FB9\u8336\u9986", ["\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F", "\u540E\u9762\u5404\u7AD9\u6574\u4F53\u987A\u5EF6 1 \u5C0F\u65F6", "\u6D2A\u5D16\u6D1E\u4E0E\u5343\u53AE\u95E8\u591C\u666F\u4FDD\u7559"], "\u5F71\u54CD\uFF1A\u4E0B\u5348\u591A 1 \u5C0F\u65F6\u4F11\u606F\uFF0C\u6700\u540E\u4E00\u7AD9\u987A\u5EF6", "\u786E\u8BA4\u653E\u677E\u65B9\u6848", "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u6574\u4F53\u987A\u5EF6", "relax", "\u63A8\u8350")
    ]
  },
  busy: {
    intent: "\u660E\u5929\u4E0A\u5348\u4E34\u65F6\u6709\u4E8B\uFF0C\u6CA1\u529E\u6CD5\u6309\u539F\u8BA1\u5212\u51FA\u53D1",
    reason: "\u4E0A\u5348\u6709\u4E8B",
    ask: "\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u5E72\u8106\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    chips: ["\u5FD9\u5230\u4E2D\u5348", "\u5FD9\u5230\u4E0B\u5348", "\u53EA\u662F\u665A\u4E00\u70B9"],
    reply: "\u660E\u767D\uFF0C\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\uFF0C\u665A\u4E0A\u7684\u591C\u666F\u8FD8\u7559\u7740\u3002",
    plans: [
      plan3("A", "\u65B9\u6848 A \xB7 \u4E0A\u5348\u7559\u7A7A", ["\u4E0A\u5348\u4E0D\u6392\u666F\u70B9\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348", "\u540E\u9762\u5404\u7AD9\u987A\u5EF6 2 \u5C0F\u65F6", "\u591C\u6E38\u7167\u65E7\u4F46\u65F6\u95F4\u540E\u79FB"], "\u5F71\u54CD\uFF1A\u4E0A\u5348\u7A7A\u51FA\u6765\uFF0C\u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "\u786E\u8BA4\u4E0A\u5348\u7559\u7A7A", "\u4E0A\u5348\u7559\u7A7A \xB7 \u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6", "busy", "\u63A8\u8350")
    ]
  },
  hotel: {
    intent: "\u4ECA\u665A\u60F3\u6362\u4E2A\u5730\u65B9\u4F4F\uFF0C\u6700\u597D\u79BB\u89E3\u653E\u7891\u8FD1\u4E00\u70B9",
    reason: "\u60F3\u4F4F\u5F97\u5B89\u9759\u4E9B",
    ask: "\u60F3\u4F4F\u89E3\u653E\u7891\u770B\u6C5F\u666F\uFF0C\u8FD8\u662F\u66F4\u60F3\u6328\u7740\u8F7B\u8F68\u7AD9\u65B9\u4FBF\u901B\uFF1F",
    chips: ["\u89E3\u653E\u7891\u6C5F\u666F", "\u8F7B\u8F68\u7AD9\u9644\u8FD1", "\u5B89\u9759\u7684\u9662\u5B50"],
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u89E3\u653E\u7891\u7684\u6C5F\u666F\u9152\u5E97\uFF0C\u5F53\u5929\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\uFF0C\u65E9\u4E0A\u4E5F\u4E0D\u7528\u6253\u8F66\u3002",
    plans: [
      plan3("A", "\u6362\u4F4F\u5BBF \xB7 \u6362\u5230\u89E3\u653E\u7891", ["\u6BCF\u665A\u4F4F\u89E3\u653E\u7891 \xB7 \u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u56DE\u9152\u5E97", "\u65E9\u4E0A\u51FA\u53D1\u5C11\u6253\u8F66 15 \u5206\u949F", "\u623F\u5DEE\u7EA6 +120 \u5143/\u665A"], "\u5F71\u54CD\uFF1A\u5269\u4E0B\u51E0\u665A\u540C\u4E00\u5BB6\uFF0C\u884C\u674E\u4E0D\u7528\u642C", "\u786E\u8BA4\u6362\u9152\u5E97", "\u4F4F\u5BBF\u6362\u6210\u89E3\u653E\u7891\u6C5F\u666F\u9152\u5E97 \xB7 \u6BCF\u665A\u6B65\u884C 10 \u5206\u949F", "hotel", "\u63A8\u8350")
    ]
  }
};
var CHAT_BEFORE3 = {
  time: {
    ...CHAT_OPTIONS3.time,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u884C\u7A0B\u63A8\u8FDF\u4E00\u70B9\u51FA\u53D1",
    ask: "\u597D\u7684\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u5B89\u6392\u53EF\u4EE5\u8C03\u3002\u662F\u60F3\u665A\u4E00\u70B9\u51FA\u95E8\uFF0C\u8FD8\u662F\u60F3\u5C11\u722C\u70B9\u5761\uFF1F",
    reply: "\u77E5\u9053\u4E86\u3002\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u89E3\u653E\u7891\u6539\u6210\u77ED\u7EBF\uFF0C\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u73EE\u59D0\u706B\u9505\u548C\u9E45\u5CAD\u4E8C\u5382\u7684\u65F6\u95F4\u90FD\u4E0D\u53D8\u3002"
  },
  relax: {
    ...CHAT_OPTIONS3.relax,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u8282\u594F\u653E\u6162\u4E00\u70B9",
    ask: "\u6CA1\u95EE\u9898\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u60F3\u5C11\u722C\u70B9\u5761\uFF0C\u8FD8\u662F\u60F3\u7559\u4E00\u6BB5\u65F6\u95F4\u5750\u4E0B\u6765\u559D\u7897\u8336\uFF1F",
    reply: "\u597D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0B\u5348\u63D2 1 \u5C0F\u65F6\u6C5F\u8FB9\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u51E0\u7AD9\u6574\u4F53\u987A\u5EF6\uFF0C\u4E0D\u7528\u8D76\u3002"
  },
  busy: {
    ...CHAT_OPTIONS3.busy,
    intent: "\u6211\u60F3\u628A\u65C5\u884C\u7B2C\u4E00\u5929\u7684\u4E0A\u5348\u7559\u7A7A",
    ask: "\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5927\u6982\u5FD9\u5230\u51E0\u70B9\uFF1F\u6211\u628A\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u8FD8\u662F\u4E0B\u5348\u518D\u5F00\u59CB\uFF1F",
    reply: "\u660E\u767D\uFF0C\u65C5\u884C\u7B2C\u4E00\u5929\u4E0A\u5348\u5148\u7559\u7A7A\uFF0C\u7B2C\u4E00\u7AD9\u632A\u5230\u4E2D\u5348\uFF0C\u540E\u9762\u51E0\u7AD9\u987A\u5EF6\u3002"
  },
  hotel: {
    ...CHAT_OPTIONS3.hotel,
    intent: "\u6211\u60F3\u6362\u4E00\u5BB6\u9152\u5E97\u4F4F",
    ask: "\u597D\u7684\uFF0C\u4F4F\u5BBF\u53EF\u4EE5\u6362\u3002\u60F3\u4F4F\u89E3\u653E\u7891\u770B\u6C5F\u666F\uFF0C\u8FD8\u662F\u66F4\u5B89\u9759\u4E00\u70B9\u7684\u5730\u65B9\uFF1F",
    reply: "\u597D\uFF0C\u6211\u628A\u4F4F\u5BBF\u6362\u5230\u89E3\u653E\u7891\u7684\u6C5F\u666F\u9152\u5E97\uFF0C\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\u3002"
  }
};
var GUIDES4 = [
  {
    id: "chongqing-4d",
    title: "\u91CD\u5E864\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565",
    cardTitle: "\u91CD\u5E864\u65E5\u6162\u6E38\u8DEF\u7EBF",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86\u65C5\u884C \xB7 \u5C71\u57CE\u4E0E\u591C\u666F",
    city: "\u91CD\u5E86",
    caption: "\u4ECE\u89E3\u653E\u7891\u51FA\u53D1\uFF0C\u628A\u7ACB\u4F53\u5C71\u57CE\u8D70\u6210\u4E00\u6761\u7EBF",
    routeNote: "4 \u5929 \xB7 \u591C\u6E38\u53CB\u597D \xB7 \u5C71\u57CE\u6162\u8D70",
    img: CQ.hongyadong,
    likes: 1620,
    comments: 108,
    routes: [
      { tag: "01", title: "\u89E3\u653E\u7891 \xB7 \u674E\u5B50\u575D", desc: "\u706B\u9505\u3001\u8F7B\u8F68\u7A7F\u697C\u4E0E\u9E45\u5CAD\u4E8C\u5382" },
      { tag: "02", title: "\u78C1\u5668\u53E3 \xB7 \u6D2A\u5D16\u6D1E", desc: "\u53E4\u9547\u3001\u65E7\u5740\uFF0C\u665A\u4E0A\u770B\u540A\u811A\u697C\u4EAE\u706F" },
      { tag: "03", title: "\u5C71\u57CE\u6B65\u9053 \xB7 \u957F\u6C5F\u7D22\u9053", desc: "\u722C\u5761\u4E0A\u574E\uFF0C\u5750\u7F06\u8F66\u8FC7\u6C5F" },
      { tag: "04", title: "\u6B66\u9686 \xB7 \u5929\u751F\u4E09\u6865", desc: "\u51FA\u57CE\u4E00\u5929\uFF0C\u770B\u5580\u65AF\u7279\u5730\u8C8C" }
    ],
    intro: "\u91CD\u5E86\u7684\u8DEF\u662F\u7ACB\u4F53\u7684\uFF0C\u522B\u60F3\u7740\u4E00\u5929\u628A\u666F\u70B9\u8D70\u5B8C\u3002\u56DB\u5929\u91CC\u6BCF\u5929\u53EA\u5B9A\u4E00\u4E2A\u65B9\u5411\uFF1A\u4E0A\u5348\u901B\u4E00\u5904\uFF0C\u4E0B\u5348\u8D70\u4E00\u6BB5\uFF0C\u665A\u4E0A\u7559\u7ED9\u6C5F\u8FB9\u7684\u706F\u3002",
    body: "\u7B2C\u4E00\u5929\u4ECE\u89E3\u653E\u7891\u5F00\u59CB\uFF0C\u4E2D\u5348\u5728\u4F69\u59D0\u5403\u4E5D\u5BAB\u683C\uFF0C\u4E0B\u5348\u53BB\u674E\u5B50\u575D\u7B49\u4E00\u8D9F\u8F7B\u8F68\u7A7F\u697C\uFF0C\u508D\u665A\u5230\u9E45\u5CAD\u4E8C\u5382\u770B\u4E24\u6C5F\u3002\u7B2C\u4E8C\u5929\u4E0A\u5348\u53BB\u78C1\u5668\u53E3\uFF0C\u9752\u77F3\u677F\u8DEF\u8D70\u4E00\u6BB5\u5C31\u591F\uFF0C\u4E2D\u5348\u5403\u53E4\u9547\u9E21\u6742\uFF0C\u4E0B\u5348\u5230\u767D\u516C\u9986\uFF0C\u5929\u9ED1\u540E\u5230\u6D2A\u5D16\u6D1E\uFF0C\u4ECE 11 \u5C42\u5F80\u4E0B\u901B\u5230\u5609\u6EE8\u8DEF\uFF0C\u518D\u4E0A\u5343\u53AE\u95E8\u5927\u6865\u770B\u5168\u666F\u3002\u7B2C\u4E09\u5929\u8D70\u5C71\u57CE\u6B65\u9053\uFF0C\u4E2D\u5348\u82B1\u5E02\u8C4C\u6742\u9762\uFF0C\u4E0B\u5348\u6E56\u5E7F\u4F1A\u9986\uFF0C\u508D\u665A\u5750\u957F\u6C5F\u7D22\u9053\u8FC7\u6C5F\uFF0C\u665A\u4E0A\u5728\u5357\u6EE8\u8DEF\u770B\u6E1D\u4E2D\u706F\u706B\u3002\u6700\u540E\u4E00\u5929\u53BB\u6B66\u9686\uFF0C\u5929\u751F\u4E09\u6865\u8D70\u4E09\u5C0F\u65F6\uFF0C\u4E2D\u5348\u519C\u5BB6\u83DC\uFF0C\u4E0B\u5348\u4ED9\u5973\u5C71\u8349\u539F\u6536\u5C3E\u3002"
  },
  {
    id: "hongyadong-night",
    title: "\u6D2A\u5D16\u6D1E\u591C\u666F\uFF1A\u4ECE\u5343\u53AE\u95E8\u5927\u6865\u8D70\u56DE\u5609\u6EE8\u8DEF",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u91CD\u5E86 \xB7 \u6D2A\u5D16\u6D1E \xB7 \u591C\u6E38",
    city: "\u91CD\u5E86",
    caption: "\u5148\u4E0A\u6865\u770B\u5168\u666F\uFF0C\u518D\u4E0B\u5230\u6C5F\u8FB9\u770B\u8FD1\u666F",
    routeNote: "\u591C\u6E38 \xB7 \u7EA6 2 \u5C0F\u65F6 \xB7 19:30 \u540E\u706F\u5149\u5168\u5F00",
    img: CQ.hongyadong,
    likes: 2200,
    comments: 3,
    intro: "\u6D2A\u5D16\u6D1E\u7684\u706F\u5927\u6982\u4E03\u70B9\u534A\u5168\u4EAE\u3002\u6700\u597D\u7684\u987A\u5E8F\u662F\u5148\u4E0A\u5343\u53AE\u95E8\u5927\u6865\u770B\u5168\u666F\uFF0C\u518D\u4E0B\u5230\u5609\u6EE8\u8DEF\u770B\u8FD1\u666F\u3002",
    body: "\u522B\u5728\u4EBA\u6700\u591A\u7684\u9876\u5C42\u6324\u7740\u5F80\u4E0B\u8D70\u3002\u4ECE\u5343\u53AE\u95E8\u5927\u6865\u7684\u5F15\u6865\u4E0A\u53BB\uFF0C\u7AD9\u5728\u6865\u4E2D\u6BB5\u5C31\u80FD\u628A\u6D2A\u5D16\u6D1E\u548C\u8EAB\u540E\u7684\u9AD8\u697C\u4E00\u8D77\u62CD\u8FDB\u753B\u9762\u3002\u62CD\u5B8C\u4E0B\u6865\u5230\u5609\u6EE8\u8DEF\uFF0C\u6CBF\u7740\u6C5F\u8FB9\u5F80\u6D2A\u5D16\u6D1E\u8D70\uFF0C\u540A\u811A\u697C\u4E00\u5C42\u5C42\u538B\u5728\u5934\u9876\uFF0C\u6BD4\u5728\u666F\u533A\u91CC\u66F4\u6709\u7ACB\u4F53\u611F\u3002\u4E5D\u70B9\u4EE5\u540E\u4EBA\u5C11\u4E00\u4E9B\u3002",
    routes: [
      { tag: "01", title: "\u5343\u53AE\u95E8\u5927\u6865\u5F15\u6865", desc: "\u5148\u770B\u5168\u666F\uFF0C\u6865\u4E0A\u98CE\u5927" },
      { tag: "02", title: "\u6D2A\u5D16\u6D1E 11 \u5C42\u5E73\u53F0", desc: "\u4ECE\u8FD9\u91CC\u5F80\u4E0B\u901B\uFF0C\u4E0D\u6324\u9876\u5C42" },
      { tag: "03", title: "\u5609\u6EE8\u8DEF\u6C5F\u8FB9", desc: "\u8FD1\u8DDD\u79BB\u770B\u540A\u811A\u697C\uFF0C\u4E5D\u70B9\u540E\u4EBA\u5C11" }
    ]
  },
  {
    id: "hongyadong-avoid",
    title: "\u6D2A\u5D16\u6D1E\u600E\u4E48\u901B\u4E0D\u5403\u4E8F\uFF1A3 \u4E2A\u907F\u5F00\u4EBA\u6F6E\u7684\u5165\u53E3",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86 \xB7 \u6D2A\u5D16\u6D1E \xB7 \u907F\u5751",
    city: "\u91CD\u5E86",
    caption: "\u522B\u4ECE\u9876\u5C42\u5F80\u4E0B\u6324\uFF0C\u4ECE\u5609\u6EE8\u8DEF\u8D70\u4E0A\u6765",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u52A8\u7EBF\u4E3A\u4E3B \xB7 \u907F\u5F00 20:00 \u9AD8\u5CF0",
    img: CQ.hongyadong,
    likes: 1300,
    comments: 3,
    intro: "\u6D2A\u5D16\u6D1E\u4E0D\u662F\u4E0D\u597D\u901B\uFF0C\u662F\u5165\u53E3\u9009\u9519\u4E86\u3002\u4ECE\u5609\u6EE8\u8DEF\u8FDB\u300111 \u5C42\u51FA\uFF0C\u80FD\u5C11\u6392\u4E00\u534A\u7684\u961F\u3002",
    body: "\u4ECE\u5609\u6EE8\u8DEF\u5165\u53E3\u8FDB\u53BB\uFF0C\u5148\u770B\u6C5F\u8FB9\u90A3\u4E00\u6392\u540A\u811A\u697C\uFF0C\u518D\u5750\u7535\u68AF\u5230 11 \u5C42\uFF0C\u4ECE\u4E0A\u5F80\u4E0B\u8D70\u4E00\u5C42\u5C42\u901B\u3002\u516B\u70B9\u524D\u540E\u662F\u5BA2\u6D41\u6700\u9AD8\u5CF0\uFF0C\u5C3D\u91CF\u63D0\u524D\u5230\u6216\u4E5D\u70B9\u540E\u518D\u6765\u3002\u6CA7\u767D\u8DEF\u51FA\u53E3\u6253\u8F66\u65B9\u4FBF\uFF0C\u522B\u5728\u9876\u5C42\u95E8\u53E3\u4E00\u76F4\u7B49\u3002",
    routes: [
      { tag: "01", title: "\u5609\u6EE8\u8DEF\u5165\u53E3", desc: "\u4ECE\u6C5F\u8FB9\u8FDB\uFF0C\u5148\u770B\u540A\u811A\u697C\u8FD1\u666F" },
      { tag: "02", title: "\u7535\u68AF\u4E0A 11 \u5C42", desc: "\u4ECE\u4E0A\u5F80\u4E0B\u901B\uFF0C\u4E0D\u8D70\u56DE\u5934\u8DEF" },
      { tag: "03", title: "\u6CA7\u767D\u8DEF\u51FA\u53E3", desc: "\u6253\u8F66\u65B9\u4FBF\uFF0C\u907F\u5F00\u9876\u5C42\u9AD8\u5CF0" }
    ]
  },
  {
    id: "hongyadong-food",
    title: "\u6D2A\u5D16\u6D1E\u5468\u8FB9\uFF1A3 \u5BB6\u4E0D\u6392\u961F\u7684\u706B\u9505",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u91CD\u5E86 \xB7 \u6D2A\u5D16\u6D1E \xB7 \u7F8E\u98DF",
    city: "\u91CD\u5E86",
    caption: "\u666F\u533A\u7684\u5E97\u5148\u8DF3\u8FC7\uFF0C\u5F80\u6CA7\u767D\u8DEF\u91CC\u8D70",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u7F8E\u98DF\u6E05\u5355 \xB7 \u5EFA\u8BAE\u9519\u5CF0",
    img: CQ.peijie,
    likes: 1180,
    comments: 3,
    intro: "\u6D2A\u5D16\u6D1E\u666F\u533A\u91CC\u7684\u5E97\u6392\u961F\u4E45\u3001\u4EF7\u683C\u9AD8\uFF0C\u5F80\u6CA7\u767D\u8DEF\u548C\u5C0F\u4EC0\u5B57\u91CC\u8D70\u5341\u5206\u949F\u5C31\u6709\u672C\u5730\u4EBA\u5E38\u5403\u7684\u706B\u9505\u3002",
    body: "\u7B2C\u4E00\u5BB6\u5728\u6CA7\u767D\u8DEF\u652F\u5DF7\uFF0C\u4E5D\u5BAB\u683C\u9505\u5E95\u504F\u8FA3\uFF0C\u8170\u7247\u8981\u73B0\u5207\u3002\u7B2C\u4E8C\u5BB6\u5728\u5C0F\u4EC0\u5B57\u5730\u94C1\u53E3\u9644\u8FD1\uFF0C\u665A\u4E0A\u516B\u70B9\u534A\u540E\u7FFB\u53F0\u5FEB\u3002\u7B2C\u4E09\u5BB6\u662F\u5C45\u6C11\u697C\u4E0B\u7684\u8001\u5E97\uFF0C\u73AF\u5883\u4E00\u822C\u4F46\u6BDB\u809A\u548C\u9E2D\u80A0\u65B0\u9C9C\u3002\u666F\u533A\u91CC\u7684\u5976\u8336\u548C\u5C0F\u5403\u53EF\u4EE5\u7565\u8FC7\uFF0C\u628A\u809A\u5B50\u7559\u7ED9\u706B\u9505\u3002\u8FD9\u6761\u53EA\u662F\u6E05\u5355\uFF0C\u6392\u4E0D\u8FDB\u5F53\u5929\u65F6\u95F4\u8F74\u3002",
    routes: [
      { tag: "01", title: "\u6CA7\u767D\u8DEF\u652F\u5DF7 \xB7 \u4E5D\u5BAB\u683C", desc: "\u8170\u7247\u73B0\u5207\uFF0C\u8FA3\u5EA6\u53EF\u4EE5\u8C03" },
      { tag: "02", title: "\u5C0F\u4EC0\u5B57 \xB7 \u5C45\u6C11\u697C\u8001\u5E97", desc: "\u516B\u70B9\u534A\u540E\u7FFB\u53F0\u5FEB" },
      { tag: "03", title: "\u9910\u540E\u53BB\u6C5F\u8FB9\u8D70\u8D70", desc: "\u6CBF\u5609\u6EE8\u8DEF\u6D88\u98DF\uFF0C\u770B\u5BF9\u5CB8\u706F\u5F71" }
    ]
  },
  {
    id: "qiansimen-walk",
    title: "\u5343\u53AE\u95E8\u5927\u6865\uFF1A\u4ECE\u89E3\u653E\u7891\u8D70\u5230\u6C5F\u5317\u5634",
    author: "\u6865\u4E0A\u7684\u98CE",
    meta: "\u91CD\u5E86 \xB7 \u5343\u53AE\u95E8\u5927\u6865 \xB7 \u6B65\u884C",
    city: "\u91CD\u5E86",
    caption: "\u6865\u4E0A\u98CE\u5927\uFF0C\u4E24\u6C5F\u5728\u811A\u4E0B\u5206\u5F00",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u6B65\u884C\u7EA6 2 \u516C\u91CC \xB7 \u508D\u665A\u5408\u9002",
    img: CQ.qiansimen,
    likes: 980,
    comments: 3,
    intro: "\u5343\u53AE\u95E8\u5927\u6865\u662F\u770B\u4E24\u6C5F\u6700\u7701\u529B\u7684\u4F4D\u7F6E\u3002\u4ECE\u89E3\u653E\u7891\u8D70\u5230\u6865\u5934\uFF0C\u518D\u8FC7\u6865\u5230\u6C5F\u5317\u5634\uFF0C\u4E00\u8DEF\u4E0D\u7528\u722C\u5761\u3002",
    body: "\u508D\u665A\u4ECE\u89E3\u653E\u7891\u51FA\u53D1\uFF0C\u8D70\u5230\u5343\u53AE\u95E8\u5927\u6865\u5F15\u6865\u5927\u7EA6\u5341\u5206\u949F\u3002\u6865\u4E2D\u6BB5\u662F\u62CD\u6D2A\u5D16\u6D1E\u7684\u6700\u4F73\u4F4D\u7F6E\uFF0C\u5F80\u53E6\u4E00\u8FB9\u80FD\u770B\u5230\u5609\u9675\u6C5F\u548C\u957F\u6C5F\u4EA4\u6C47\u3002\u8FC7\u6865\u5230\u6C5F\u5317\u5634\uFF0C\u5927\u5267\u9662\u524D\u7684\u5E7F\u573A\u9002\u5408\u6B47\u811A\u3002\u98CE\u5927\uFF0C\u79CB\u51AC\u8BB0\u5F97\u5E26\u4EF6\u5916\u5957\u3002",
    routes: [
      { tag: "01", title: "\u6865\u5934\u89C2\u666F\u53F0", desc: "\u89E3\u653E\u7891\u6B65\u884C\u5341\u5206\u949F\u5230" },
      { tag: "02", title: "\u6865\u4E2D\u6BB5 \xB7 \u4E24\u6C5F\u89C6\u91CE", desc: "\u62CD\u6D2A\u5D16\u6D1E\u7684\u6700\u4F73\u4F4D\u7F6E" },
      { tag: "03", title: "\u6C5F\u5317\u5634 \xB7 \u5927\u5267\u9662", desc: "\u8FC7\u6865\u6B47\u811A\uFF0C\u770B\u5BF9\u5CB8\u706F\u706B" }
    ]
  },
  {
    id: "qiansimen-night",
    title: "\u5343\u53AE\u95E8\u5927\u6865\u591C\u666F\uFF1A19:30 \u540E\u7684\u6700\u4F73\u673A\u4F4D",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u91CD\u5E86 \xB7 \u5343\u53AE\u95E8\u5927\u6865 \xB7 \u591C\u666F",
    city: "\u91CD\u5E86",
    caption: "\u6865\u4E2D\u6BB5\u62CD\u6D2A\u5D16\u6D1E\uFF0C\u6865\u5934\u62CD\u4E24\u6C5F",
    routeNote: "\u591C\u6E38 \xB7 \u7EA6 1 \u5C0F\u65F6 \xB7 \u706F\u5149 19:30 \u540E\u5168\u5F00",
    img: CQ.qiansimen,
    likes: 1750,
    comments: 3,
    intro: "\u60F3\u770B\u6D2A\u5D16\u6D1E\u5168\u666F\uFF0C\u4E0D\u7528\u6324\u8FDB\u666F\u533A\u3002\u5343\u53AE\u95E8\u5927\u6865\u6865\u4E2D\u6BB5\u89C6\u91CE\u6700\u6B63\uFF0C\u6865\u5934\u5219\u80FD\u62CD\u5230\u4E24\u6C5F\u4EA4\u6C47\u3002",
    body: "\u4E03\u70B9\u534A\u4EE5\u540E\u706F\u5168\u4EAE\uFF0C\u6865\u4E2D\u6BB5\u7684\u680F\u6746\u8FB9\u662F\u6700\u62A2\u624B\u7684\u673A\u4F4D\uFF0C\u60F3\u62CD\u7A7A\u666F\u53EF\u4EE5\u63D0\u524D\u5341\u5206\u949F\u5230\u3002\u7528\u5E7F\u89D2\u628A\u6D2A\u5D16\u6D1E\u548C\u80CC\u540E\u7684\u9AD8\u697C\u4E00\u8D77\u6536\u8FDB\u6765\uFF0C\u6BD4\u5728\u666F\u533A\u91CC\u4EF0\u62CD\u66F4\u6709\u6C14\u52BF\u3002\u62CD\u5B8C\u4ECE\u6865\u5934\u4E0B\u5230\u5609\u6EE8\u8DEF\uFF0C\u6CBF\u6C5F\u8D70\u56DE\u6D2A\u5D16\u6D1E\u3002",
    routes: [
      { tag: "01", title: "\u6865\u4E2D\u6BB5 \xB7 \u6D2A\u5D16\u6D1E\u5168\u666F", desc: "\u5E7F\u89D2\u6536\u8FDB\u540A\u811A\u697C\u548C\u9AD8\u697C" },
      { tag: "02", title: "\u6865\u5934 \xB7 \u4E24\u6C5F\u4EA4\u6C47", desc: "\u5F80\u671D\u5929\u95E8\u65B9\u5411\u770B" },
      { tag: "03", title: "\u4E0B\u6865\u5230\u5609\u6EE8\u8DEF", desc: "\u6CBF\u6C5F\u8D70\u56DE\u6D2A\u5D16\u6D1E" }
    ]
  },
  {
    id: "qiansimen-food",
    title: "\u5343\u53AE\u95E8\u6865\u4E0B\uFF1A3 \u5BB6\u5C0F\u9762\u4E0E\u591C\u5BB5",
    author: "\u4E00\u7897\u5C0F\u9762",
    meta: "\u91CD\u5E86 \xB7 \u5343\u53AE\u95E8\u5927\u6865 \xB7 \u7F8E\u98DF",
    city: "\u91CD\u5E86",
    caption: "\u6865\u4E0B\u7684\u5C0F\u9762\u644A\uFF0C\u65E9\u4E0A\u6BD4\u591C\u91CC\u66F4\u70ED\u95F9",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u7F8E\u98DF\u6E05\u5355 \xB7 \u65E9\u5348\u9910\u5408\u9002",
    img: CQ.huashi,
    likes: 890,
    comments: 3,
    intro: "\u5343\u53AE\u95E8\u5927\u6865\u6865\u4E0B\u7684\u5DF7\u5B50\u91CC\u85CF\u7740\u51E0\u5BB6\u5C0F\u9762\u548C\u591C\u5BB5\u644A\uFF0C\u4E0D\u7528\u53BB\u666F\u533A\u91CC\u6392\u961F\u3002",
    body: "\u65E9\u4E0A\u4E03\u70B9\u524D\u540E\uFF0C\u6865\u4E0B\u7684\u5C0F\u9762\u644A\u6700\u70ED\u95F9\uFF0C\u8C4C\u6742\u9762\u5E72\u6E9C\u52A0\u4E2A\u714E\u86CB\u3002\u4E2D\u5348\u53EF\u4EE5\u5403\u9644\u8FD1\u7684\u8C46\u82B1\u996D\uFF0C\u914D\u4E00\u789F\u70E7\u767D\u3002\u665A\u4E0A\u4ECE\u6D2A\u5D16\u6D1E\u4E0B\u6765\uFF0C\u5DF7\u53E3\u8FD8\u6709\u70E4\u8111\u82B1\u548C\u51B0\u7C89\u3002\u8FD9\u6761\u53EA\u662F\u6E05\u5355\uFF0C\u6392\u4E0D\u8FDB\u5F53\u5929\u65F6\u95F4\u8F74\u3002",
    routes: [
      { tag: "01", title: "\u6865\u4E0B\u8C4C\u6742\u9762", desc: "\u5E72\u6E9C\u52A0\u714E\u86CB\uFF0C\u65E9\u4E0A\u6700\u70ED\u95F9" },
      { tag: "02", title: "\u8C46\u82B1\u996D \xB7 \u70E7\u767D", desc: "\u4E2D\u5348\u5403\uFF0C\u7FFB\u53F0\u5FEB" },
      { tag: "03", title: "\u5DF7\u53E3\u591C\u5BB5", desc: "\u70E4\u8111\u82B1\u914D\u51B0\u7C89" }
    ]
  }
];
var CHONGQING_SPOT_PAGES = {
  hongyadong: {
    id: "hongyadong",
    name: "\u6D2A\u5D16\u6D1E",
    cityId: "chongqing",
    cityName: "\u91CD\u5E86",
    hero: CQ.hongyadong,
    heading: "\u6D2A\u5D16\u6D1E\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 152 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "hongyadong-night",
        title: "\u6D2A\u5D16\u6D1E\u591C\u666F\uFF1A\u4ECE\u5343\u53AE\u95E8\u5927\u6865\u8D70\u56DE\u5609\u6EE8\u8DEF",
        meta: "\u591C\u6E38\u5C0F\u5468 \xB7 \u6536\u85CF 2.2k \xB7 \u591C\u6E38",
        img: CQ.hongyadong,
        covers: ["qiansimen"],
        stops: [
          { name: "\u5343\u53AE\u95E8\u5927\u6865\u5F15\u6865", mins: 40, desc: "\u5148\u770B\u5168\u666F\uFF0C\u6865\u4E0A\u98CE\u5927", img: CQ.qiansimen },
          { name: "\u6D2A\u5D16\u6D1E 11 \u5C42\u5E73\u53F0", mins: 50, desc: "\u4ECE\u8FD9\u91CC\u5F80\u4E0B\u901B\uFF0C\u4E0D\u6324\u9876\u5C42", img: CQ.hongyadong },
          { name: "\u5609\u6EE8\u8DEF\u6C5F\u8FB9", mins: 40, desc: "\u8FD1\u8DDD\u79BB\u770B\u540A\u811A\u697C\uFF0C\u4E5D\u70B9\u540E\u4EBA\u5C11", img: CQ.chongqing }
        ]
      },
      {
        guideId: "hongyadong-avoid",
        title: "\u6D2A\u5D16\u6D1E\u600E\u4E48\u901B\u4E0D\u5403\u4E8F\uFF1A3 \u4E2A\u907F\u5F00\u4EBA\u6F6E\u7684\u5165\u53E3",
        meta: "\u5C71\u57CE\u722C\u5761\u738B \xB7 \u6536\u85CF 1.3k \xB7 \u907F\u5751",
        img: CQ.hongyadong,
        stops: [
          { name: "\u5609\u6EE8\u8DEF\u5165\u53E3", mins: 35, desc: "\u4ECE\u6C5F\u8FB9\u8FDB\uFF0C\u5148\u770B\u540A\u811A\u697C\u8FD1\u666F", img: CQ.chongqing },
          { name: "\u7535\u68AF\u4E0A 11 \u5C42", mins: 35, desc: "\u4ECE\u4E0A\u5F80\u4E0B\u901B\uFF0C\u4E0D\u8D70\u56DE\u5934\u8DEF", img: CQ.hongyadong },
          { name: "\u6CA7\u767D\u8DEF\u51FA\u53E3", mins: 30, desc: "\u6253\u8F66\u65B9\u4FBF\uFF0C\u907F\u5F00\u9876\u5C42\u9AD8\u5CF0", img: CQ.hongyadong }
        ]
      },
      {
        guideId: "hongyadong-food",
        title: "\u6D2A\u5D16\u6D1E\u5468\u8FB9\uFF1A3 \u5BB6\u4E0D\u6392\u961F\u7684\u706B\u9505",
        meta: "\u5403\u8D27\u963F\u54F2 \xB7 \u6536\u85CF 1.2k \xB7 \u7F8E\u98DF",
        img: CQ.peijie,
        planable: false,
        stops: [
          { name: "\u6CA7\u767D\u8DEF\u652F\u5DF7 \xB7 \u4E5D\u5BAB\u683C", mins: 70, desc: "\u8170\u7247\u73B0\u5207\uFF0C\u8FA3\u5EA6\u53EF\u4EE5\u8C03", img: CQ.peijie },
          { name: "\u5C0F\u4EC0\u5B57 \xB7 \u5C45\u6C11\u697C\u8001\u5E97", mins: 60, desc: "\u516B\u70B9\u534A\u540E\u7FFB\u53F0\u5FEB", img: CQ.food },
          { name: "\u5609\u6EE8\u8DEF\u6C5F\u8FB9\u6563\u6B65", mins: 30, desc: "\u6CBF\u6C5F\u6D88\u98DF\uFF0C\u770B\u5BF9\u5CB8\u706F\u5F71", img: CQ.chongqing }
        ]
      }
    ]
  },
  qiansimen: {
    id: "qiansimen",
    name: "\u5343\u53AE\u95E8\u5927\u6865",
    cityId: "chongqing",
    cityName: "\u91CD\u5E86",
    hero: CQ.qiansimen,
    heading: "\u5343\u53AE\u95E8\u5927\u6865\u600E\u4E48\u8D70\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 91 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "qiansimen-walk",
        title: "\u5343\u53AE\u95E8\u5927\u6865\uFF1A\u4ECE\u89E3\u653E\u7891\u8D70\u5230\u6C5F\u5317\u5634",
        meta: "\u6865\u4E0A\u7684\u98CE \xB7 \u6536\u85CF 980 \xB7 1.5 \u5C0F\u65F6",
        img: CQ.qiansimen,
        stops: [
          { name: "\u6865\u5934\u89C2\u666F\u53F0", mins: 30, desc: "\u89E3\u653E\u7891\u6B65\u884C\u5341\u5206\u949F\u5230", img: CQ.qiansimen },
          { name: "\u6865\u4E2D\u6BB5 \xB7 \u4E24\u6C5F\u89C6\u91CE", mins: 40, desc: "\u62CD\u6D2A\u5D16\u6D1E\u7684\u6700\u4F73\u4F4D\u7F6E", img: CQ.hongyadong },
          { name: "\u6C5F\u5317\u5634 \xB7 \u5927\u5267\u9662", mins: 40, desc: "\u8FC7\u6865\u6B47\u811A\uFF0C\u770B\u5BF9\u5CB8\u706F\u706B", img: CQ.qiansimen }
        ]
      },
      {
        guideId: "qiansimen-night",
        title: "\u5343\u53AE\u95E8\u5927\u6865\u591C\u666F\uFF1A19:30 \u540E\u7684\u6700\u4F73\u673A\u4F4D",
        meta: "\u591C\u6E38\u5C0F\u5468 \xB7 \u6536\u85CF 1.8k \xB7 \u591C\u666F",
        img: CQ.qiansimen,
        planable: false,
        stops: [
          { name: "\u6865\u4E2D\u6BB5 \xB7 \u6D2A\u5D16\u6D1E\u5168\u666F", mins: 35, desc: "\u5E7F\u89D2\u6536\u8FDB\u540A\u811A\u697C\u548C\u9AD8\u697C", img: CQ.hongyadong },
          { name: "\u6865\u5934 \xB7 \u4E24\u6C5F\u4EA4\u6C47", mins: 30, desc: "\u5F80\u671D\u5929\u95E8\u65B9\u5411\u770B", img: CQ.qiansimen },
          { name: "\u4E0B\u6865\u5230\u5609\u6EE8\u8DEF", mins: 30, desc: "\u6CBF\u6C5F\u8D70\u56DE\u6D2A\u5D16\u6D1E", img: CQ.chongqing }
        ]
      },
      {
        guideId: "qiansimen-food",
        title: "\u5343\u53AE\u95E8\u6865\u4E0B\uFF1A3 \u5BB6\u5C0F\u9762\u4E0E\u591C\u5BB5",
        meta: "\u4E00\u7897\u5C0F\u9762 \xB7 \u6536\u85CF 890 \xB7 \u7F8E\u98DF",
        img: CQ.huashi,
        planable: false,
        stops: [
          { name: "\u6865\u4E0B\u8C4C\u6742\u9762", mins: 30, desc: "\u5E72\u6E9C\u52A0\u714E\u86CB\uFF0C\u65E9\u4E0A\u6700\u70ED\u95F9", img: CQ.huashi },
          { name: "\u8C46\u82B1\u996D \xB7 \u70E7\u767D", mins: 40, desc: "\u4E2D\u5348\u5403\uFF0C\u7FFB\u53F0\u5FEB", img: CQ.food },
          { name: "\u5DF7\u53E3\u591C\u5BB5", mins: 30, desc: "\u70E4\u8111\u82B1\u914D\u51B0\u7C89", img: CQ.hongyadong }
        ]
      }
    ]
  }
};
var COMMENTS3 = {
  "chongqing-4d": [
    { id: "cq4-c1", avatar: "\u738B", name: "\u5C71\u57CE\u722C\u5761\u738B", meta: "12\u67088\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u6309\u8FD9\u4E2A\u8D70\u771F\u7684\u5C11\u722C\u5F88\u591A\u5761\uFF0C\u7B2C\u4E8C\u5929\u6D2A\u5D16\u6D1E\u548C\u5343\u53AE\u95E8\u8FDE\u7740\u901B\u662F\u6700\u8212\u670D\u7684\u3002" },
    { id: "cq4-c2", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67087\u65E5 \xB7 \u6444\u5F71", text: "\u6D2A\u5D16\u6D1E\u4E03\u70B9\u534A\u4EE5\u540E\u706F\u5168\u4EAE\uFF0C\u5343\u53AE\u95E8\u5927\u6865\u4E2D\u6BB5\u62CD\u5168\u666F\u6700\u597D\u3002" },
    { id: "cq4-c3", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67086\u65E5 \xB7 \u7F8E\u98DF", text: "\u4F69\u59D0\u706B\u9505\u8BB0\u5F97\u63D0\u524D\u53D6\u53F7\uFF0C\u5341\u4E00\u70B9\u534A\u524D\u53BB\u57FA\u672C\u4E0D\u7528\u7B49\u3002" }
  ],
  "hongyadong-night": [
    { id: "hyn-c1", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67088\u65E5 \xB7 \u6444\u5F71", text: "\u5148\u4E0A\u6865\u518D\u4E0B\u6C5F\u8FB9\uFF0C\u987A\u5E8F\u5BF9\u4E86\u771F\u7684\u7701\u529B\u5F88\u591A\u3002" },
    { id: "hyn-c2", avatar: "\u738B", name: "\u5C71\u57CE\u722C\u5761\u738B", meta: "12\u67086\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u4E5D\u70B9\u4EE5\u540E\u5609\u6EE8\u8DEF\u4EBA\u5C11\uFF0C\u540A\u811A\u697C\u62CD\u51FA\u6765\u66F4\u5E72\u51C0\u3002" },
    { id: "hyn-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67084\u65E5 \xB7 \u53BB\u8FC7 3 \u6B21", text: "\u6865\u4E2D\u6BB5\u673A\u4F4D\u8981\u65E9\u70B9\u53BB\uFF0C\u4E03\u70B9\u534A\u680F\u6746\u8FB9\u5C31\u6EE1\u4E86\u3002" }
  ],
  "hongyadong-avoid": [
    { id: "hya-c1", avatar: "\u738B", name: "\u5C71\u57CE\u722C\u5761\u738B", meta: "12\u67087\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u4ECE\u5609\u6EE8\u8DEF\u8FDB\u771F\u7684\u5C11\u6392\u4E00\u534A\u7684\u961F\uFF0C\u4EB2\u6D4B\u3002" },
    { id: "hya-c2", avatar: "\u590F", name: "\u5C0F\u96E8", meta: "12\u67085\u65E5 \xB7 \u65C5\u884C", text: "\u5343\u4E07\u522B\u5728\u9876\u5C42\u95E8\u53E3\u6253\u8F66\uFF0C\u8D70\u5230\u6CA7\u767D\u8DEF\u5FEB\u591A\u4E86\u3002" },
    { id: "hya-c3", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67083\u65E5 \xB7 \u7F8E\u98DF", text: "\u516B\u70B9\u524D\u5230\u80FD\u5C11\u6324\u5F88\u591A\uFF0C\u901B\u5B8C\u51FA\u6765\u6B63\u597D\u5403\u591C\u5BB5\u3002" }
  ],
  "hongyadong-food": [
    { id: "hyf-c1", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67088\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u666F\u533A\u91CC\u7684\u706B\u9505\u5148\u8DF3\u8FC7\uFF0C\u5F80\u6CA7\u767D\u8DEF\u91CC\u8D70\u5341\u5206\u949F\u3002" },
    { id: "hyf-c2", avatar: "\u9762", name: "\u4E00\u7897\u5C0F\u9762", meta: "12\u67086\u65E5 \xB7 \u7F8E\u98DF", text: "\u5C0F\u4EC0\u5B57\u90A3\u5BB6\u5C45\u6C11\u697C\u8001\u5E97\u665A\u4E0A\u516B\u70B9\u534A\u540E\u7FFB\u53F0\u5F88\u5FEB\u3002" },
    { id: "hyf-c3", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67082\u65E5 \xB7 \u65C5\u884C", text: "\u5403\u5B8C\u6CBF\u6C5F\u8D70\u56DE\u6D2A\u5D16\u6D1E\uFF0C\u6B63\u597D\u6D88\u98DF\u770B\u591C\u666F\u3002" }
  ],
  "qiansimen-walk": [
    { id: "qsw-c1", avatar: "\u98CE", name: "\u6865\u4E0A\u7684\u98CE", meta: "12\u67087\u65E5 \xB7 \u6162\u8D70", text: "\u6865\u4E0A\u98CE\u5927\u662F\u771F\u7684\uFF0C\u79CB\u5929\u53BB\u4E5F\u8981\u5E26\u4EF6\u5916\u5957\u3002" },
    { id: "qsw-c2", avatar: "\u738B", name: "\u5C71\u57CE\u722C\u5761\u738B", meta: "12\u67085\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u4ECE\u89E3\u653E\u7891\u8D70\u5230\u6865\u5934\u5341\u5206\u949F\uFF0C\u5168\u7A0B\u4E0D\u722C\u5761\u3002" },
    { id: "qsw-c3", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67081\u65E5 \xB7 \u6444\u5F71", text: "\u6865\u4E2D\u6BB5\u80FD\u540C\u65F6\u62CD\u5230\u6D2A\u5D16\u6D1E\u548C\u4E24\u6C5F\u4EA4\u6C47\u3002" }
  ],
  "qiansimen-night": [
    { id: "qsn-c1", avatar: "\u5468", name: "\u591C\u6E38\u5C0F\u5468", meta: "12\u67088\u65E5 \xB7 \u6444\u5F71", text: "\u6865\u4E2D\u6BB5\u7528\u5E7F\u89D2\u62CD\u6D2A\u5D16\u6D1E\u6700\u7A33\uFF0C\u80CC\u540E\u7684\u9AD8\u697C\u4E5F\u80FD\u6536\u8FDB\u6765\u3002" },
    { id: "qsn-c2", avatar: "\u9E7F", name: "\u65C5\u884C\u5BB6\u5C0F\u9E7F", meta: "12\u67086\u65E5 \xB7 \u65C5\u884C", text: "\u4E0D\u7528\u6324\u8FDB\u6D2A\u5D16\u6D1E\u666F\u533A\uFF0C\u6865\u4E0A\u62CD\u5168\u666F\u66F4\u8212\u670D\u3002" },
    { id: "qsn-c3", avatar: "\u98CE", name: "\u6865\u4E0A\u7684\u98CE", meta: "12\u67083\u65E5 \xB7 \u6162\u8D70", text: "\u62CD\u5B8C\u4E0B\u6865\u6CBF\u5609\u6EE8\u8DEF\u8D70\u56DE\u6D2A\u5D16\u6D1E\uFF0C\u4E00\u8DEF\u90FD\u662F\u666F\u3002" }
  ],
  "qiansimen-food": [
    { id: "qsf-c1", avatar: "\u9762", name: "\u4E00\u7897\u5C0F\u9762", meta: "12\u67087\u65E5 \xB7 \u7F8E\u98DF", text: "\u6865\u4E0B\u7684\u8C4C\u6742\u9762\u5E72\u6E9C\u52A0\u714E\u86CB\uFF0C\u65E9\u4E0A\u4E03\u70B9\u6700\u70ED\u95F9\u3002" },
    { id: "qsf-c2", avatar: "\u54F2", name: "\u5403\u8D27\u963F\u54F2", meta: "12\u67085\u65E5 \xB7 \u91CD\u5E86\u672C\u5730", text: "\u8C46\u82B1\u996D\u5403\u4E4B\u524D\u4E00\u5B9A\u8981\u52A0\u4E00\u52FA\u70E7\u767D\u6CB9\uFF0C\u5F88\u9999\u3002" },
    { id: "qsf-c3", avatar: "\u590F", name: "\u5C0F\u96E8", meta: "12\u67082\u65E5 \xB7 \u65C5\u884C", text: "\u591C\u5BB5\u644A\u7684\u70E4\u8111\u82B1\u914D\u51B0\u7C89\uFF0C\u6BD4\u666F\u533A\u91CC\u4FBF\u5B9C\u3002" }
  ]
};
var MY_GUIDES4 = [
  {
    id: "mine-cq-1",
    title: "\u91CD\u5E86\u56DB\u65E5\uFF1A\u4ECE\u89E3\u653E\u7891\u5230\u6D2A\u5D16\u6D1E",
    status: "\u8349\u7A3F",
    meta: "\u6700\u540E\u7F16\u8F91 12\u67088\u65E5",
    stats: "",
    img: CQ.hongyadong
  }
];
var SEARCH_INDEX4 = [
  { id: "s-hongyadong", kind: "\u666F\u70B9", name: "\u6D2A\u5D16\u6D1E", meta: "\u91CD\u5E86 \xB7 \u540A\u811A\u697C\u591C\u666F \xB7 \u5EFA\u8BAE\u591C\u6E38 2 \u5C0F\u65F6", img: CQ.hongyadong, to: "/spot/hongyadong/guides" },
  { id: "s-qiansimen", kind: "\u666F\u70B9", name: "\u5343\u53AE\u95E8\u5927\u6865", meta: "\u91CD\u5E86 \xB7 \u6865\u4E0A\u770B\u4E24\u6C5F \xB7 \u5EFA\u8BAE 1 \u5C0F\u65F6", img: CQ.qiansimen, to: "/spot/qiansimen/guides" },
  { id: "s-ciqikou", kind: "\u666F\u70B9", name: "\u78C1\u5668\u53E3", meta: "\u91CD\u5E86 \xB7 \u5343\u5E74\u53E4\u9547\u4E0E\u5C0F\u5403", img: CQ.ciqikou, to: "/city/chongqing" },
  { id: "g-cq4d", kind: "\u653B\u7565", name: "\u91CD\u5E864\u65E5\u6E38\u4FDD\u59C6\u7EA7\u653B\u7565", meta: "\u5C71\u57CE\u722C\u5761\u738B \xB7 4 \u5929 \xB7 \u6536\u85CF 1.6k", img: CQ.hongyadong, to: "/guides/chongqing-4d" }
];
var CHONGQING = {
  id: "chongqing",
  daysBase: DAYS_BASE4,
  daysWalk: [WALK_FIRST_DAY3, ...DAYS_BASE4.slice(1)],
  hotels: HOTELS3,
  hotelSwapped: HOTEL_SWAPPED3,
  crowdedSpots: {
    peijie: {
      id: "peijie",
      name: "\u73EE\u59D0\u8001\u706B\u9505",
      crowd: 88,
      wait: "\u7EA6 45 \u5206\u949F",
      peak: "11:30\u201313:30",
      note: "\u5348\u9910\u9AD8\u5CF0\u65F6\u6BB5\u7B49\u4F4D\u660E\u663E\uFF0C\u5F53\u524D\u53D6\u53F7\u5DF2\u6392\u5230 45 \u5206\u949F\u4EE5\u540E\uFF0C\u524D\u5F80\u53EF\u80FD\u4F1A\u5F71\u54CD\u7528\u9910\u4F53\u9A8C\u3002"
    }
  },
  alternatives: {
    peijie: [
      { id: "zhouxiong", name: "\u5468\u5E08\u5144\u5927\u5200\u8170\u7247\u706B\u9505", crowd: 45, desc: "\u5927\u5200\u8170\u7247 \xB7 \u73B0\u5207\u73B0\u6DAE", meta: "\u4EBA\u6D41\u7EA6 45% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", img: CQ.food, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u73EE\u59D0\u8001\u706B\u9505\u66FF\u6362\u4E3A\u5468\u5E08\u5144\u5927\u5200\u8170\u7247\u706B\u9505 \xB7 \u4EBA\u6D41\u7EA6 45% \xB7 \u6B65\u884C\u7EA6 8 \u5206\u949F", summary: "\u73EE\u59D0\u8001\u706B\u9505 \u2192 \u5468\u5E08\u5144\u5927\u5200\u8170\u7247\u706B\u9505 \xB7 \u907F\u5F00 88% \u5348\u9910\u9AD8\u5CF0" },
      { id: "huashi", name: "\u82B1\u5E02\u8C4C\u6742\u9762", crowd: 32, desc: "\u91CD\u5E86\u5C0F\u9762 \xB7 \u5E72\u6E9C\u8C4C\u6742", meta: "\u4EBA\u6D41\u7EA6 32% \xB7 \u6B65\u884C\u7EA6 10 \u5206\u949F", img: CQ.huashi, routeNote: "\u5DF2\u5C06\u62E5\u6324\u7684\u73EE\u59D0\u8001\u706B\u9505\u66FF\u6362\u4E3A\u82B1\u5E02\u8C4C\u6742\u9762 \xB7 \u6B65\u884C\u7EA6 10 \u5206\u949F \xB7 \u4EBA\u6D41\u7EA6 32%", summary: "\u73EE\u59D0\u8001\u706B\u9505 \u2192 \u82B1\u5E02\u8C4C\u6742\u9762 \xB7 \u5C11\u7B49\u4F4D\u7EA6 35 \u5206\u949F" }
    ]
  },
  crowdSpotId: "peijie",
  kindText: KIND_TEXT3,
  planNote: PLAN_NOTE3,
  routeNote: ROUTE_NOTE3,
  chatOptions: CHAT_OPTIONS3,
  chatBefore: CHAT_BEFORE3,
  chatQuick: [
    { label: "\u6362\u4E00\u5BB6\u9152\u5E97", to: "hotel" },
    { label: "\u628A\u51FA\u53D1\u65F6\u95F4\u632A\u540E", to: "time" },
    { label: "\u591A\u7559 1 \u5C0F\u65F6\u4F11\u606F", to: "relax" },
    { label: "\u4E0A\u5348\u6709\u4E8B", to: "busy" }
  ],
  guides: GUIDES4,
  spotPages: CHONGQING_SPOT_PAGES,
  comments: COMMENTS3,
  myGuides: MY_GUIDES4,
  searchIndex: SEARCH_INDEX4,
  hotSearch: ["\u91CD\u5E86", "\u6D2A\u5D16\u6D1E", "\u78C1\u5668\u53E3", "\u706B\u9505"],
  coords: {
    jiefangbei: { x: 20, y: 74, label: "right" },
    peijie: { x: 40, y: 56, label: "right" },
    "peijie->zhouxiong": { x: 40, y: 56, label: "right" },
    "peijie->huashi": { x: 40, y: 56, label: "right" },
    liziba: { x: 58, y: 40, label: "right" },
    erling: { x: 82, y: 24, label: "right" },
    ciqikou: { x: 26, y: 38, label: "right" },
    "ciqikou-lunch": { x: 46, y: 58, label: "right" },
    baigongguan: { x: 68, y: 72, label: "left" },
    hongyadong: { x: 78, y: 50, label: "left" },
    qiansimen: { x: 88, y: 34, label: "left" },
    shancheng: { x: 30, y: 62, label: "right" },
    huashi: { x: 52, y: 36, label: "left" },
    huguang: { x: 72, y: 60, label: "right" },
    suodao: { x: 86, y: 42, label: "left" },
    nanbin: { x: 34, y: 14, label: "right" },
    wulong: { x: 56, y: 28, label: "right" },
    "wulong-lunch": { x: 76, y: 16, label: "left" },
    xiannvshan: { x: 90, y: 48, label: "left" },
    hotel: { x: 46, y: 90, label: "right" }
  },
  rules: {
    walkFirstDay: WALK_FIRST_DAY3
  },
  copy: {
    name: "\u91CD\u5E86",
    tripTitle: (days) => `\u91CD\u5E86 \xB7 ${days}\u65E5\u6162\u6E38`,
    heroTitle: "\u91CD\u5E86\uFF0C\u6162\u4E00\u70B9\u901B",
    heroSub: "\u5C71\u57CE\u7684\u591C\uFF0C\u4ECE\u6D2A\u5D16\u6D1E\u4EAE\u8D77",
    heroImg: IMG.chongqing,
    heroAlt: "\u91CD\u5E86\u6D2A\u5D16\u6D1E\u591C\u666F",
    cityCardImg: IMG.chongqing,
    currentSpotFallback: "\u89E3\u653E\u7891",
    nextCard: { img: CQ.peijie, alt: "\u73EE\u59D0\u8001\u706B\u9505", title: "\u73EE\u59D0\u8001\u706B\u9505\u5348\u9910", sub: "\u8DDD\u89E3\u653E\u7891\u6B65\u884C\u7EA6 10 \u5206\u949F", meta: "\u4E0B\u4E00\u7AD9 \xB7 12:00" },
    sheet: {
      sub: "\u7B2C 1 \u5929 \xB7 10:00\u201311:30 \xB7 \u89E3\u653E\u7891 \u2192 \u6B65\u884C\u8857",
      spotPath: "/spot/hongyadong/guides",
      spotName: "\u6D2A\u5D16\u6D1E",
      spotSub: "\u6D2A\u5D16\u6D1E\u76F8\u5173\u7684 3 \u6761\u8DEF\u7EBF\u4E0E\u4F53\u9A8C",
      recordSub: "\u4FDD\u5B58\u5230\u4ECA\u5929\u7684\u6D2A\u5D16\u6D1E\u6761\u76EE"
    },
    journalLine: "\u6700\u559C\u6B22\u7684\u8FD8\u662F\u5343\u53AE\u95E8\u5927\u6865\u4E0A\u90A3\u9635\u6C5F\u98CE\u3002",
    commentPlaceholder: "\u6BD4\u5982\uFF1A\u6D2A\u5D16\u6D1E\u4E03\u70B9\u534A\u4EE5\u540E\u706F\u624D\u5168\u4EAE\uFF0C\u522B\u53BB\u592A\u65E9\u3002",
    draft: {
      title: "\u91CD\u5E86\u56DB\u65E5\uFF1A\u4ECE\u89E3\u653E\u7891\u5230\u6D2A\u5D16\u6D1E",
      route: "\u89E3\u653E\u7891 \u2192 \u73EE\u59D0\u706B\u9505 \u2192 \u674E\u5B50\u575D \u2192 \u6D2A\u5D16\u6D1E",
      feeling: "\u6E05\u6668\u7684\u89E3\u653E\u7891\u5F88\u70ED\u95F9\uFF0C\u5C71\u57CE\u7684\u5761\u4E00\u6761\u63A5\u4E00\u6761\u3002\u4E2D\u5348\u5728\u4F69\u59D0\u5403\u4E86\u4E5D\u5BAB\u683C\u706B\u9505\uFF0C\u4E0B\u5348\u770B\u8F7B\u8F68\u7A7F\u697C\uFF0C\u508D\u665A\u5230\u9E45\u5CAD\u4E8C\u5382\uFF0C\u5929\u9ED1\u540E\u6D2A\u5D16\u6D1E\u7684\u706F\u4E00\u5C42\u5C42\u4EAE\u8D77\u6765\u3002"
    },
    planIntro: "\u4E00\u4EFD\u6162\u6E38\u91CD\u5E86\u7684\u4E13\u5C5E\u8BA1\u5212",
    planHint: "\u9009\u51E0\u5929\u5C31\u53EA\u6392\u51E0\u5929\uFF08\u8FD9\u6761\u91CD\u5E86\u7EBF\u8DEF\u6700\u957F 4 \u5929\uFF09\uFF0C\u5929\u6570\u4E0D\u540C\uFF0C\u884C\u7A0B\u548C\u52A9\u624B\u8BF4\u6CD5\u90FD\u4F1A\u8DDF\u7740\u53D8\u3002",
    assistantIntro: "\u6211\u60F3\u8C03\u6574\u8FD9\u8D9F\u91CD\u5E86\u884C\u7A0B",
    meDuring: "\u91CD\u5E86\u7B2C 1 \u5929 \xB7 \u6B63\u5728\u6E38\u89C8\u89E3\u653E\u7891",
    meAfter: (dayLabel2) => `\u5B8C\u6210\u91CD\u5E86${dayLabel2}\u65E5\u6162\u6E38 \xB7 \u7559\u4F4F\u6BCF\u4E00\u6B65`,
    publishMeta: "\u91CD\u5E86 \xB7 4 \u5929 \xB7 \u89E3\u653E\u7891 / \u6D2A\u5D16\u6D1E / \u78C1\u5668\u53E3",
    myGuideMeta: "\u521A\u521A\u53D1\u5E03 \xB7 \u91CD\u5E86 \xB7 4 \u5929",
    crowdAnchorName: "\u73EE\u59D0\u8001\u706B\u9505",
    homeDuringSub: "\u91CD\u5E86 \xB7 \u7B2C 1 \u5929"
  }
};

// ../web/src/data/spotGuides.ts
var DEFS = [
  {
    id: "spot-nanqiao",
    spotIds: ["nanqiao"],
    title: "\u5357\u6865\u8001\u53F7\uFF1A\u6865\u5934\u90A3\u987F\u5DDD\u83DC\u600E\u4E48\u70B9",
    author: "\u9648\u4E00\u7897",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u7F8E\u98DF",
    city: "\u6210\u90FD",
    caption: "\u5341\u4E00\u70B9\u524D\u5230\uFF0C\u7A97\u8FB9\u90A3\u6392\u8FD8\u7A7A\u7740",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u4EBA\u5747 60 \xB7 \u907F\u5F00 11:30 \u9AD8\u5CF0",
    img: "/img/chengdu-food.jpg",
    intro: "\u4ECE\u90FD\u6C5F\u5830\u666F\u533A\u51FA\u6765\u8D70\u5230\u5357\u6865\uFF0C\u6865\u5934\u8FD9\u987F\u5DDD\u83DC\u522B\u8D76\u5728\u6B63\u5348\u6392\u961F\u7684\u65F6\u5019\u53BB\u3002",
    body: "\u5341\u4E00\u70B9\u524D\u5230\u57FA\u672C\u80FD\u5750\u7A97\u8FB9\uFF0C\u592B\u59BB\u80BA\u7247\u5148\u4E0A\uFF0C\u849C\u6CE5\u767D\u8089\u548C\u751C\u6C34\u9762\u968F\u540E\uFF0C\u4E24\u4E2A\u4EBA\u70B9\u4E09\u6837\u5C31\u591F\u3002\u5341\u4E8C\u70B9\u4EE5\u540E\u53D6\u53F7\u8981\u7B49\u56DB\u5341\u5206\u949F\uFF0C\u5B81\u53EF\u628A\u5348\u9910\u63D0\u524D\u534A\u5C0F\u65F6\uFF0C\u5403\u5B8C\u6CBF\u5ECA\u6865\u6563\u6B65\u56DE\u704C\u53BF\u53E4\u57CE\uFF0C\u6B63\u597D\u63A5\u4E0A\u4E0B\u5348\u7684\u884C\u7A0B\u3002",
    routes: [
      ["\u592B\u59BB\u80BA\u7247 \xB7 \u5148\u4E0A", "\u7EA2\u6CB9\u9999\u4F46\u4E0D\u51B2\uFF0C\u4E24\u4EBA\u4E00\u4EFD\u521A\u597D"],
      ["\u849C\u6CE5\u767D\u8089\u4E0E\u751C\u6C34\u9762", "\u4E3B\u98DF\u522B\u70B9\u591A\uFF0C\u540E\u9762\u8FD8\u6709\u5C0F\u5403"],
      ["\u5357\u6865\u5ECA\u6865\u6563\u6B65", "\u5403\u5B8C\u6CBF\u6865\u8D70\u5341\u5206\u949F\uFF0C\u56DE\u704C\u53BF\u53E4\u57CE"]
    ],
    comment: "\u5341\u4E00\u70B9\u524D\u5230\u4E0D\u7528\u7B49\u53F7\uFF0C\u7A97\u8FB9\u80FD\u770B\u89C1\u5ECA\u6865\uFF0C\u6BD4\u6324\u5728\u6B63\u5348\u8212\u670D\u592A\u591A\u3002"
  },
  {
    id: "spot-guanxian",
    spotIds: ["guanxian"],
    title: "\u704C\u53BF\u53E4\u57CE\uFF1A\u53EA\u8D70\u5357\u8857\u90A3\u4E00\u6761",
    author: "\u963F\u5C9A",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u53E4\u57CE",
    city: "\u6210\u90FD",
    caption: "\u77F3\u677F\u8DEF\u5E73\u6574\uFF0C\u901B\u5230\u5ECA\u6865\u5C31\u6298\u8FD4",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5C11 \xB7 \u9002\u5408\u4E0B\u5348",
    img: "/img/hefang.jpg",
    intro: "\u53E4\u57CE\u4E0D\u7528\u5168\u901B\uFF0C\u5357\u8857\u4E00\u6761\u77F3\u677F\u8DEF\u52A0\u5ECA\u6865\uFF0C\u5C31\u628A\u8001\u704C\u53BF\u7684\u6837\u5B50\u770B\u5B8C\u4E86\u3002",
    body: "\u4ECE\u5357\u6865\u90A3\u5934\u8FDB\uFF0C\u6CBF\u5357\u8857\u6162\u6162\u8D70\uFF0C\u8DEF\u9762\u5E73\u6574\u4E0D\u7D2F\u811A\u3002\u8857\u5C3E\u7684\u5ECA\u6865\u662F\u62CD\u5CB7\u6C5F\u7684\u597D\u4F4D\u7F6E\uFF0C\u8FC7\u53BB\u5C31\u662F\u6C5F\u8FB9\u6B65\u9053\u3002\u4E0B\u5348\u4E24\u4E09\u70B9\u5149\u7EBF\u6700\u8F6F\uFF0C\u901B\u5230\u5ECA\u6865\u6298\u8FD4\u521A\u597D\u4E24\u5C0F\u65F6\uFF0C\u665A\u4E0A\u8FD8\u8981\u7559\u65F6\u95F4\u7ED9\u84DD\u773C\u6CEA\u3002",
    routes: [
      ["\u5357\u8857 \xB7 \u77F3\u677F\u8DEF", "\u4ECE\u5357\u6865\u8FDB\uFF0C\u5148\u4E0D\u62D0\u652F\u8DEF"],
      ["\u5ECA\u6865 \xB7 \u770B\u5CB7\u6C5F", "\u8857\u5C3E\u6298\u8FD4\u70B9\uFF0C\u6C5F\u9762\u89C6\u91CE\u6700\u5F00"],
      ["\u5DF7\u53E3\u4E00\u7897\u751C\u6C34\u9762", "\u56DE\u7A0B\u987A\u624B\u5403\uFF0C\u522B\u5360\u6B63\u9910\u65F6\u95F4"]
    ],
    comment: "\u5E26\u7238\u5988\u8D70\u8FD9\u6761\u6700\u7701\u4E8B\uFF0C\u5168\u7A0B\u6CA1\u53F0\u9636\uFF0C\u4E24\u5C0F\u65F6\u521A\u597D\u3002"
  },
  {
    id: "spot-renmin",
    spotIds: ["renmin"],
    title: "\u4EBA\u6C11\u516C\u56ED\uFF1A\u4E00\u76D6\u7897\u8336\u5750\u4E00\u4E0A\u5348",
    author: "\u76D6\u7897\u8336\u5BA2",
    meta: "\u6210\u90FD \xB7 \u5E02\u4E95 \xB7 \u8336\u9986",
    city: "\u6210\u90FD",
    caption: "\u7EED\u6C34\u4E0D\u7528\u558A\uFF0C\u7AF9\u6905\u4E00\u5750\u5C31\u662F\u4E00\u4E0A\u5348",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u5750\u7740\u4E3A\u4E3B \xB7 \u5EFA\u8BAE\u4E0A\u5348",
    img: "/img/hefang-a.jpg",
    intro: "\u6210\u90FD\u7684\u4E0A\u5348\u8BE5\u6D6A\u8D39\u5728\u8336\u793E\u91CC\uFF0C\u9E64\u9E23\u8336\u793E\u7684\u76D6\u7897\u8336\u80FD\u4E00\u76F4\u7EED\u6C34\u3002",
    body: "\u4E5D\u70B9\u534A\u524D\u540E\u5230\u8FD8\u6709\u7AF9\u6905\uFF0C\u70B9\u4E00\u7897\u8336\u5C31\u5750\u4E0B\uFF0C\u91C7\u8033\u5E08\u5085\u4F1A\u8FC7\u6765\u95EE\u4E00\u58F0\u3002\u4E0D\u7528\u8D76\u666F\u70B9\uFF0C\u5750\u5230\u5341\u4E00\u70B9\u534A\u518D\u6162\u6162\u7A7F\u5230\u5BBD\u7A84\u5DF7\u5B50\uFF0C\u6B63\u597D\u907F\u5F00\u4E2D\u5348\u6700\u6324\u7684\u90A3\u9635\u3002",
    routes: [
      ["\u9E64\u9E23\u8336\u793E \xB7 \u5360\u4F4D", "\u4E5D\u70B9\u534A\u524D\u7AF9\u6905\u8FD8\u591A"],
      ["\u76D6\u7897\u8336\u4E0E\u91C7\u8033", "\u7EED\u6C34\u4E0D\u7528\u558A\uFF0C\u5750\u6EE1\u4E00\u5C0F\u65F6"],
      ["\u7A7F\u8FC7\u516C\u56ED\u53BB\u5BBD\u7A84", "\u4ECE\u5317\u95E8\u51FA\uFF0C\u6B65\u884C\u5341\u6765\u5206\u949F"]
    ],
    comment: "\u522B\u53EA\u5750\u5341\u5206\u949F\u5C31\u8D70\uFF0C\u8FD9\u5730\u65B9\u662F\u8981\u5750\u4E00\u4E0A\u5348\u624D\u6709\u5473\u9053\u7684\u3002"
  },
  {
    id: "spot-kuixinglou",
    spotIds: ["kuixinglou", "nanqiao->kuixinglou"],
    title: "\u594E\u661F\u697C\u8857\uFF1A\u4E32\u4E32\u4E0E\u51B0\u7C89\u7684\u508D\u665A",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u6210\u90FD \xB7 \u5E02\u4E95 \xB7 \u5C0F\u5403",
    city: "\u6210\u90FD",
    caption: "\u8FB9\u8D70\u8FB9\u5403\uFF0C\u4E94\u70B9\u53BB\u4E0D\u7528\u6392\u961F",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u8FB9\u8D70\u8FB9\u5403 \xB7 \u5EFA\u8BAE\u508D\u665A",
    img: "/img/hefang-food.jpg",
    intro: "\u4ECE\u5BBD\u7A84\u5DF7\u5B50\u51FA\u6765\u5F80\u594E\u661F\u697C\u8857\u8D70\uFF0C\u4E32\u4E32\u3001\u5192\u6912\u706B\u8FA3\u3001\u51B0\u7C89\u4E00\u8DEF\u6392\u5F00\u3002",
    body: "\u4E94\u70B9\u524D\u540E\u5230\uFF0C\u4E32\u4E32\u90A3\u5BB6\u57FA\u672C\u4E0D\u6392\u961F\u3002\u5148\u62FF\u4E00\u628A\u7D20\u83DC\u548C\u725B\u8089\uFF0C\u914D\u4E00\u7897\u51B0\u7C89\u89E3\u8FA3\uFF0C\u8FB9\u8D70\u8FB9\u5403\u6BD4\u5750\u4E0B\u70B9\u4E00\u684C\u8212\u670D\u3002\u5403\u5B8C\u5F80\u56DE\u8D70\u5C31\u662F\u5BBD\u7A84\u5DF7\u5B50\u7684\u591C\u706F\uFF0C\u52A8\u7EBF\u4E0D\u7528\u6298\u8FD4\u3002",
    routes: [
      ["\u4E32\u4E32 \xB7 \u5148\u62FF\u7D20\u83DC", "\u725B\u8089\u548C\u85D5\u7247\u6700\u7A33\uFF0C\u522B\u4E00\u6B21\u62FF\u592A\u591A"],
      ["\u5192\u6912\u706B\u8FA3", "\u8FA3\u5EA6\u53EF\u4EE5\u8C03\uFF0C\u914D\u51B0\u7C89\u521A\u597D"],
      ["\u4E00\u7897\u51B0\u7C89\u6536\u5C3E", "\u5F80\u56DE\u8D70\u5C31\u662F\u5BBD\u7A84\u5DF7\u5B50\u591C\u706F"]
    ],
    comment: "\u4E94\u70B9\u53BB\u51E0\u4E4E\u4E0D\u6392\u961F\uFF0C\u4E03\u70B9\u4EE5\u540E\u5C31\u8981\u7AD9\u7740\u7B49\u4E86\u3002"
  },
  {
    id: "spot-zhongyazi",
    spotIds: ["nanqiao->zhongyazi"],
    title: "\u949F\u9E2D\u5B50\uFF1A\u7FFB\u53F0\u5FEB\u7684\u5DDD\u5473\u5C0F\u789F",
    author: "\u4E00\u7897\u996D",
    meta: "\u6210\u90FD \xB7 \u90FD\u6C5F\u5830 \xB7 \u7F8E\u98DF",
    city: "\u6210\u90FD",
    caption: "\u5357\u6865\u6324\u7684\u65F6\u5019\uFF0C\u8D70\u516B\u5206\u949F\u5C31\u6709\u4F4D\u5B50",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u7FFB\u53F0\u5FEB \xB7 \u5C11\u7B49\u4F4D\u7EA6 30 \u5206\u949F",
    img: "/img/chengdu-food.jpg",
    intro: "\u5357\u6865\u5348\u9910\u9AD8\u5CF0\u7B49\u4F4D\u592A\u4E45\u65F6\uFF0C\u949F\u9E2D\u5B50\u662F\u6B65\u884C\u516B\u5206\u949F\u5C31\u80FD\u5750\u4E0B\u7684\u66FF\u4EE3\u3002",
    body: "\u5364\u5473\u548C\u5DDD\u5473\u5C0F\u789F\u4E0A\u5F97\u5FEB\uFF0C\u4E24\u4E2A\u4EBA\u70B9\u4E09\u6837\u52A0\u4E00\u7897\u6C64\u5C31\u591F\uFF0C\u4EBA\u5747\u6BD4\u6865\u5934\u8FD8\u4F4E\u4E00\u70B9\u3002\u5403\u5B8C\u6CBF\u5357\u6865\u56DE\u53BB\uFF0C\u4E0B\u5348\u7684\u704C\u53BF\u53E4\u57CE\u4E00\u70B9\u4E0D\u803D\u8BEF\u3002",
    routes: [
      ["\u5364\u5473\u62FC\u76D8", "\u5148\u4E0A\u51B7\u789F\uFF0C\u7B49\u4F4D\u7684\u7A7A\u6863\u5C31\u7701\u4E86"],
      ["\u5DDD\u5473\u5C0F\u789F\u4E0E\u6C64", "\u4E24\u8364\u4E00\u7D20\uFF0C\u522B\u6309\u6B63\u9910\u70B9"],
      ["\u6B65\u884C\u56DE\u5357\u6865", "\u516B\u5206\u949F\uFF0C\u63A5\u4E0B\u5348\u7684\u53E4\u57CE"]
    ],
    comment: "\u6362\u4E86\u8FD9\u5BB6\u53CD\u800C\u5403\u5F97\u66F4\u4ECE\u5BB9\uFF0C\u56DE\u53BB\u6B63\u597D\u63A5\u4E0A\u53E4\u57CE\u3002"
  },
  {
    id: "spot-wuhou",
    spotIds: ["wuhou"],
    title: "\u6B66\u4FAF\u7960\uFF1A\u7EA2\u5899\u7AF9\u5F71\u7684 2 \u5C0F\u65F6",
    author: "\u7EA2\u5899\u5E38\u5BA2",
    meta: "\u6210\u90FD \xB7 \u4E09\u56FD \xB7 \u4EBA\u6587",
    city: "\u6210\u90FD",
    caption: "\u7EA2\u5899\u90A3\u9053\u7AF9\u5F71\uFF0C\u4E0A\u5348\u5149\u6700\u659C",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5E73\u7F13 \xB7 \u9002\u5408\u4E0A\u5348",
    img: "/img/lingyin-hall.jpg",
    intro: "\u6B66\u4FAF\u7960\u4E0D\u7528\u8D76\uFF0C\u7EA2\u5899\u7AF9\u5F71\u3001\u4E09\u4E49\u5E99\u548C\u60E0\u9675\u987A\u7740\u8D70\u4E00\u5708\u521A\u597D\u4E24\u5C0F\u65F6\u3002",
    body: "\u4E5D\u70B9\u534A\u5F00\u95E8\u5C31\u8FDB\uFF0C\u7EA2\u5899\u90A3\u6BB5\u4EBA\u6700\u5C11\uFF0C\u5149\u4ECE\u7AF9\u53F6\u7F1D\u91CC\u659C\u8FC7\u6765\u6700\u597D\u62CD\u3002\u4E2D\u8F74\u51E0\u8FDB\u6BBF\u6162\u6162\u770B\uFF0C\u51FA\u95E8\u5DE6\u624B\u8FB9\u5C31\u662F\u9526\u91CC\uFF0C\u4E0B\u5348\u76F4\u63A5\u63A5\u4E0A\uFF0C\u4E0D\u7528\u518D\u6253\u8F66\u3002",
    routes: [
      ["\u7EA2\u5899\u7AF9\u5F71\u5C0F\u5F84", "\u8FDB\u95E8\u5148\u53F3\u62D0\uFF0C\u4EBA\u6700\u5C11\u7684\u4E00\u6BB5"],
      ["\u4E2D\u8F74\u6BBF\u5B87\u4E0E\u60E0\u9675", "\u987A\u7740\u8D70\u4E00\u5708\uFF0C\u7EA6\u4E00\u5C0F\u65F6"],
      ["\u4FA7\u95E8\u76F4\u901A\u9526\u91CC", "\u51FA\u95E8\u5DE6\u624B\u8FB9\u5C31\u662F\u53E4\u8857"]
    ],
    comment: "\u7EA2\u5899\u90A3\u6BB5\u4E5D\u70B9\u534A\u524D\u51E0\u4E4E\u6CA1\u4EBA\uFF0C\u5341\u70B9\u540E\u65C5\u884C\u56E2\u5C31\u5230\u4E86\u3002"
  },
  {
    id: "spot-jinli",
    spotIds: ["jinli"],
    title: "\u9526\u91CC\uFF1A\u4ECE\u7EA2\u5899\u90A3\u5934\u901B\u5230\u508D\u665A",
    author: "\u706F\u5F71",
    meta: "\u6210\u90FD \xB7 \u53E4\u8857 \xB7 \u5C0F\u5403",
    city: "\u6210\u90FD",
    caption: "\u706F\u7B3C\u4EAE\u8D77\u6765\u4E4B\u524D\uFF0C\u5148\u8D70\u5B8C\u9752\u77F3\u677F",
    routeNote: "\u7EA6 3 \u5C0F\u65F6 \xB7 \u4E0B\u5348\u5230\u508D\u665A \xB7 \u5C0F\u5403\u4E3A\u4E3B",
    img: "/img/hefang-b.jpg",
    intro: "\u4ECE\u6B66\u4FAF\u7960\u4FA7\u95E8\u8FDB\u9526\u91CC\uFF0C\u4E0B\u5348\u7684\u9752\u77F3\u677F\u548C\u508D\u665A\u7684\u706F\u7B3C\u662F\u4E24\u79CD\u6837\u5B50\u3002",
    body: "\u4E0B\u5348\u5148\u8D70\u4E3B\u8857\uFF0C\u5DDD\u5267\u53D8\u8138\u7684\u573A\u5B50\u6574\u70B9\u5F00\u4E00\u573A\uFF1B\u5C0F\u5403\u522B\u5728\u4E3B\u8857\u6324\uFF0C\u5F80\u5DF7\u5B50\u91CC\u8D70\u51E0\u6B65\u4EF7\u683C\u5DEE\u4E00\u534A\u3002\u5929\u6697\u4E0B\u6765\u706F\u7B3C\u4E00\u8DEF\u4EAE\u8FC7\u53BB\uFF0C\u6536\u5C3E\u6B63\u597D\u5F80\u5408\u6C5F\u4EAD\u65B9\u5411\u53BB\u5750\u591C\u6E38\u9526\u6C5F\u7684\u8239\u3002",
    routes: [
      ["\u4E3B\u8857 \xB7 \u9752\u77F3\u677F", "\u4E0B\u5348\u5148\u8D70\u4E00\u904D\uFF0C\u4EBA\u6BD4\u508D\u665A\u5C11"],
      ["\u5DDD\u5267\u4E0E\u5DF7\u5B50\u5C0F\u5403", "\u6574\u70B9\u4E00\u573A\uFF0C\u5F80\u652F\u5DF7\u627E\u4FBF\u5B9C\u7684\u644A"],
      ["\u706F\u7B3C\u4EAE\u8D77\u540E\u5F80\u4E1C", "\u987A\u8DEF\u53BB\u5408\u6C5F\u4EAD\u7801\u5934"]
    ],
    comment: "\u522B\u5728\u4E3B\u8857\u5403\u6B63\u9910\uFF0C\u5F80\u652F\u5DF7\u8D70\u4E94\u5341\u7C73\uFF0C\u540C\u6837\u7684\u4E1C\u897F\u4FBF\u5B9C\u4E00\u534A\u3002"
  },
  {
    id: "spot-jinjiang",
    spotIds: ["jinjiang"],
    title: "\u591C\u6E38\u9526\u6C5F\uFF1A\u5408\u6C5F\u4EAD\u4E0A\u8239\u4E4B\u540E",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u6210\u90FD \xB7 \u591C\u6E38 \xB7 \u6C5F\u666F",
    city: "\u6210\u90FD",
    caption: "\u8239\u5F00\u51FA\u53BB\uFF0C\u4E24\u5CB8\u7684\u706F\u624D\u8FDE\u6210\u4E00\u6761\u7EBF",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 19:00 \u90A3\u73ED\u521A\u597D\u5929\u9ED1\u900F",
    img: "/img/qiantang.jpg",
    intro: "\u5408\u6C5F\u4EAD\u7801\u5934\u4E0A\u8239\uFF0C\u5341\u4E5D\u70B9\u90A3\u73ED\u5929\u521A\u597D\u9ED1\u900F\uFF0C\u4E24\u5CB8\u706F\u5149\u5168\u5F00\u3002",
    body: "\u63D0\u524D\u5341\u4E94\u5206\u949F\u5230\u7801\u5934\u53D6\u7968\uFF0C\u9760\u53F3\u8237\u80FD\u770B\u5230\u5B89\u987A\u5ECA\u6865\u90A3\u4E00\u4FA7\u7684\u706F\u3002\u8239\u7A0B\u7EA6\u4E00\u5C0F\u65F6\uFF0C\u56DE\u7A0B\u6CBF\u6C5F\u8D70\u5341\u5206\u949F\u5C31\u662F\u592A\u53E4\u91CC\u65B9\u5411\uFF0C\u672B\u73ED\u4E4B\u540E\u6253\u8F66\u4E5F\u597D\u53EB\u3002\u6C5F\u8FB9\u98CE\u5927\uFF0C\u79CB\u51AC\u5E26\u4EF6\u5916\u5957\u3002",
    routes: [
      ["\u5408\u6C5F\u4EAD\u7801\u5934", "\u63D0\u524D\u5341\u4E94\u5206\u949F\u53D6\u7968\uFF0C\u9760\u53F3\u8237"],
      ["\u5B89\u987A\u5ECA\u6865\u706F\u5F71", "\u8239\u8FC7\u6865\u6D1E\u65F6\u662F\u5168\u7A0B\u6700\u597D\u7684\u673A\u4F4D"],
      ["\u56DE\u7A0B\u6CBF\u6C5F\u6563\u6B65", "\u5341\u5206\u949F\u63A5\u56DE\u5E02\u533A"]
    ],
    comment: "\u5341\u4E5D\u70B9\u90A3\u73ED\u5929\u9ED1\u5F97\u521A\u597D\uFF0C\u65E9\u4E00\u73ED\u706F\u8FD8\u6CA1\u5168\u5F00\u3002"
  },
  {
    id: "spot-panda",
    spotIds: ["panda"],
    title: "\u718A\u732B\u57FA\u5730\uFF1A\u4E0A\u5348\u5148\u770B\u6708\u4EAE\u4EA7\u623F",
    author: "\u679C\u679C\u7238",
    meta: "\u6210\u90FD \xB7 \u4EB2\u5B50 \xB7 \u718A\u732B",
    city: "\u6210\u90FD",
    caption: "\u4E5D\u70B9\u524D\u8FDB\u56ED\uFF0C\u4E0A\u5348\u6700\u6D3B\u8DC3",
    routeNote: "\u7EA6 3 \u5C0F\u65F6 \xB7 \u5EFA\u8BAE\u4E0A\u5348 \xB7 \u4EB2\u5B50\u53CB\u597D",
    img: "/img/xixi.jpg",
    intro: "\u718A\u732B\u4E0A\u5348\u6700\u6D3B\u8DC3\uFF0C\u8FDB\u56ED\u5148\u53BB\u6708\u4EAE\u4EA7\u623F\uFF0C\u522B\u5728\u95E8\u53E3\u7684\u9986\u5B50\u8017\u65F6\u95F4\u3002",
    body: "\u4E5D\u70B9\u524D\u8FDB\u56ED\uFF0C\u5148\u5750\u63A5\u9A73\u8F66\u5230\u6700\u91CC\u9762\u7684\u6708\u4EAE\u4EA7\u623F\uFF0C\u518D\u4E00\u8DEF\u5F80\u56DE\u901B\uFF0C\u52A8\u7EBF\u4E0D\u6298\u8FD4\u3002\u5341\u4E00\u70B9\u4EE5\u540E\u5927\u591A\u56DE\u5C4B\u7761\u89C9\uFF0C\u6240\u4EE5\u628A\u6700\u60F3\u770B\u7684\u4E24\u5904\u653E\u5728\u6700\u524D\u9762\u3002\u56ED\u533A\u5761\u4E0D\u591A\uFF0C\u63A8\u8F66\u4E5F\u8D70\u5F97\u52A8\u3002",
    routes: [
      ["\u63A5\u9A73\u8F66\u76F4\u8FBE\u6708\u4EAE\u4EA7\u623F", "\u6700\u91CC\u9762\u5148\u901B\uFF0C\u907F\u5F00\u56DE\u5934\u8DEF"],
      ["\u5E7C\u5E74\u56ED\u4E0E\u522B\u5885\u533A", "\u4E0A\u5348\u6D3B\u8DC3\uFF0C\u5341\u4E00\u70B9\u540E\u9646\u7EED\u4F11\u606F"],
      ["\u5F80\u56DE\u8D70\u5230\u51FA\u53E3", "\u987A\u8DEF\u770B\u5929\u9E45\u6E56\uFF0C\u4E0D\u6298\u8FD4"]
    ],
    comment: "\u5148\u5750\u8F66\u5230\u6700\u91CC\u9762\u518D\u5F80\u56DE\u8D70\uFF0C\u80FD\u7701\u4E00\u534A\u8DEF\uFF0C\u63A8\u8F66\u4E5F\u597D\u63A8\u3002"
  },
  {
    id: "spot-chunxi",
    spotIds: ["chunxi"],
    title: "\u6625\u7199\u8DEF\uFF1A\u722C\u5899\u718A\u732B\u4E0E\u8001\u5546\u5708",
    author: "\u901B\u8857\u7684\u732B",
    meta: "\u6210\u90FD \xB7 \u5546\u5708 \xB7 \u6253\u5361",
    city: "\u6210\u90FD",
    caption: "\u722C\u5899\u718A\u732B\u5728\u697C\u89D2\uFF0C\u62AC\u5934\u624D\u770B\u5F97\u89C1",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u6B65\u884C\u4E3A\u4E3B \xB7 \u4E0B\u5348\u5408\u9002",
    img: "/img/hefang-craft.jpg",
    intro: "\u4ECE\u718A\u732B\u57FA\u5730\u56DE\u6765\uFF0C\u4E0B\u5348\u7684\u6625\u7199\u8DEF\u9002\u5408\u6162\u6162\u901B\uFF0C\u722C\u5899\u718A\u732B\u662F\u7B2C\u4E00\u4E2A\u6253\u5361\u70B9\u3002",
    body: "\u722C\u5899\u718A\u732B\u5728IFS\u697C\u89D2\uFF0C\u4ECE\u8857\u5BF9\u9762\u62CD\u5168\u666F\u66F4\u5B8C\u6574\u3002\u4E3B\u8857\u5F80\u5357\u8D70\u4E00\u6BB5\u5C31\u591F\uFF0C\u4E0D\u5FC5\u628A\u6574\u4E2A\u5546\u5708\u8D70\u5B8C\uFF1B\u508D\u665A\u62D0\u8FDB\u592A\u53E4\u91CC\uFF0C\u9662\u843D\u90A3\u8FB9\u7684\u706F\u6BD4\u8857\u9762\u597D\u770B\u3002",
    routes: [
      ["IFS \u722C\u5899\u718A\u732B", "\u8857\u5BF9\u9762\u62CD\u5168\u666F\uFF0C\u522B\u6324\u5728\u697C\u4E0B"],
      ["\u6625\u7199\u8DEF\u4E3B\u8857", "\u5F80\u5357\u8D70\u4E00\u6BB5\u5373\u53EF"],
      ["\u508D\u665A\u62D0\u8FDB\u592A\u53E4\u91CC", "\u9662\u843D\u706F\u4EAE\u8D77\u6765\u518D\u901B"]
    ],
    comment: "\u718A\u732B\u5728\u4E03\u697C\u5916\u9762\u90A3\u9762\u5899\uFF0C\u7AD9\u8857\u5BF9\u9762\u53CD\u800C\u62CD\u5F97\u5168\u3002"
  },
  {
    id: "spot-taikoo",
    spotIds: ["taikoo"],
    title: "\u592A\u53E4\u91CC\uFF1A\u9662\u843D\u4E0E\u5FEB\u95EA\u5E97\u7684\u508D\u665A",
    author: "\u9662\u5B50\u5496\u5561",
    meta: "\u6210\u90FD \xB7 \u9662\u843D \xB7 \u508D\u665A",
    city: "\u6210\u90FD",
    caption: "\u706F\u4EAE\u8D77\u6765\uFF0C\u8001\u9662\u5B50\u7684\u5929\u4E95\u6BD4\u8857\u9762\u5B89\u9759",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u508D\u665A \xB7 \u6162\u901B\u4E3A\u4E3B",
    img: "/img/p_36064195.jpg",
    intro: "\u592A\u53E4\u91CC\u9002\u5408\u6536\u5C3E\uFF0C\u5FEB\u95EA\u5E97\u548C\u8001\u9662\u843D\u6328\u5728\u4E00\u8D77\uFF0C\u508D\u665A\u706F\u4EAE\u65F6\u6700\u597D\u770B\u3002",
    body: "\u4ECE\u6625\u7199\u8DEF\u90A3\u5934\u8FDB\uFF0C\u5148\u6311\u4E00\u4E24\u5BB6\u5FEB\u95EA\u5E97\uFF0C\u518D\u62D0\u8FDB\u9662\u843D\u533A\u627E\u5BB6\u5496\u5561\u5750\u4E0B\u3002\u5929\u4E95\u90A3\u4FA7\u6BD4\u8857\u9762\u5B89\u9759\u5F97\u591A\uFF0C\u4E0D\u7528\u8D76\uFF0C\u6536\u5C3E\u5750\u534A\u5C0F\u65F6\u518D\u56DE\u9152\u5E97\u521A\u597D\u3002",
    routes: [
      ["\u5FEB\u95EA\u5E97\u4E0E\u8857\u9762", "\u4ECE\u6625\u7199\u8DEF\u4E00\u4FA7\u8FDB\uFF0C\u987A\u8DEF\u770B\u4E24\u5BB6"],
      ["\u9662\u843D\u533A \xB7 \u5929\u4E95", "\u62D0\u8FDB\u53BB\u4EBA\u7ACB\u523B\u5C11\u4E00\u534A"],
      ["\u9662\u5B50\u5496\u5561\u6536\u5C3E", "\u5750\u534A\u5C0F\u65F6\u518D\u56DE\u9152\u5E97"]
    ],
    comment: "\u9662\u843D\u533A\u90A3\u51E0\u5BB6\u5496\u5561\u4E0D\u50AC\u4EBA\uFF0C\u5929\u4E95\u6BD4\u8857\u9762\u5B89\u9759\u592A\u591A\u3002"
  },
  // ---------- 苏州 ----------
  {
    id: "spot-songhelou",
    spotIds: ["songhelou"],
    title: "\u677E\u9E64\u697C\uFF1A\u677E\u9F20\u9CDC\u9C7C\u600E\u4E48\u70B9",
    author: "\u59D1\u82CF\u5C0F\u98DF\u5BA2",
    meta: "\u82CF\u5DDE \xB7 \u89C2\u524D\u8857 \xB7 \u7F8E\u98DF",
    city: "\u82CF\u5DDE",
    caption: "\u5341\u4E00\u70B9\u534A\u524D\u5165\u5EA7\uFF0C\u7A97\u8FB9\u8FD8\u6709\u4F4D\u5B50",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u4EBA\u5747 120 \xB7 \u907F\u5F00 11:30 \u9AD8\u5CF0",
    img: "/img/hefang-food.jpg",
    intro: "\u89C2\u524D\u8857\u7684\u677E\u9E64\u697C\u662F\u82CF\u5E2E\u83DC\u8001\u5B57\u53F7\uFF0C\u677E\u9F20\u9CDC\u9C7C\u3001\u54CD\u6CB9\u9CDD\u7CCA\u548C\u6E05\u7092\u867E\u4EC1\u662F\u5E38\u70B9\u7684\u4E09\u6837\u3002",
    body: "\u5341\u4E00\u70B9\u534A\u524D\u5230\u57FA\u672C\u4E0D\u7528\u53D6\u53F7\uFF0C\u677E\u9F20\u9CDC\u9C7C\u73B0\u70B8\u8981\u7B49\u4E00\u4F1A\u513F\uFF0C\u5148\u70B9\u4E00\u789F\u5364\u9E2D\u548C\u65F6\u852C\u3002\u4E24\u4E2A\u4EBA\u70B9\u4E09\u6837\u5C31\u591F\uFF0C\u751C\u53E3\u504F\u91CD\uFF0C\u914D\u78A7\u87BA\u6625\u521A\u597D\u3002\u5403\u5B8C\u6CBF\u89C2\u524D\u8857\u5F80\u4E1C\u8D70\u5341\u5206\u949F\u5C31\u662F\u5E73\u6C5F\u8DEF\u53E3\u3002",
    routes: [
      ["\u677E\u9F20\u9CDC\u9C7C", "\u9178\u751C\u53E3\uFF0C\u4E24\u4EBA\u4E00\u4EFD\u521A\u597D"],
      ["\u54CD\u6CB9\u9CDD\u7CCA\u4E0E\u867E\u4EC1", "\u8D81\u70ED\u5403\uFF0C\u522B\u7B49\u51C9\u4E86"],
      ["\u6B65\u884C\u53BB\u5E73\u6C5F\u8DEF", "\u996D\u540E\u6CBF\u89C2\u524D\u8857\u5F80\u4E1C\u5341\u5206\u949F"]
    ],
    comment: "\u5341\u4E00\u70B9\u534A\u524D\u5230\u4E0D\u7528\u53D6\u53F7\uFF0C\u677E\u9F20\u9CDC\u9C7C\u4E0A\u5F97\u6BD4\u60F3\u8C61\u4E2D\u5FEB\u3002"
  },
  {
    id: "spot-tongdexing",
    spotIds: ["songhelou->tongdexing"],
    title: "\u540C\u5F97\u5174\uFF1A\u4E00\u7897\u67AB\u9547\u5927\u9762",
    author: "\u9762\u9999",
    meta: "\u82CF\u5DDE \xB7 \u5341\u5168\u8857 \xB7 \u7F8E\u98DF",
    city: "\u82CF\u5DDE",
    caption: "\u7116\u8089\u4E0E\u7206\u9C7C\uFF0C\u6C64\u5934\u6E05\u4EAE",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u7FFB\u53F0\u5FEB \xB7 \u5C11\u7B49\u4F4D\u7EA6 25 \u5206\u949F",
    img: "/img/hefang-food.jpg",
    intro: "\u677E\u9E64\u697C\u6392\u961F\u65F6\uFF0C\u5341\u5168\u8857\u7684\u540C\u5F97\u5174\u662F\u6B65\u884C\u5341\u5206\u949F\u5C31\u80FD\u5750\u4E0B\u7684\u82CF\u5F0F\u9762\u9986\u3002",
    body: "\u7EA2\u6C64\u6216\u767D\u6C64\u6309\u53E3\u5473\u9009\uFF0C\u7116\u8089\u3001\u7206\u9C7C\u548C\u9999\u83C7\u6D47\u5934\u90FD\u4E0D\u9519\u3002\u9762\u4E00\u4E0A\u6765\u5148\u628A\u7116\u8089\u6309\u8FDB\u6C64\u91CC\uFF0C\u62CC\u5F00\u5403\u3002\u7FFB\u53F0\u5FEB\uFF0C\u5403\u5B8C\u6CBF\u5341\u5168\u8857\u8D70\u4E00\u6BB5\u6B63\u597D\u6D88\u98DF\u3002",
    routes: [
      ["\u70B9\u5355 \xB7 \u7116\u8089\u9762", "\u6C64\u5934\u6E05\u4EAE\uFF0C\u7116\u8089\u5165\u53E3\u5373\u5316"],
      ["\u7206\u9C7C\u4E0E\u9999\u83C7\u6D47\u5934", "\u4E24\u4EBA\u5206\u7740\u70B9\u4E24\u4EFD"],
      ["\u5341\u5168\u8857\u6563\u6B65", "\u996D\u540E\u5F80\u56DE\u8D70\u5341\u5206\u949F"]
    ],
    comment: "\u6362\u5230\u8FD9\u91CC\u53CD\u800C\u66F4\u4ECE\u5BB9\uFF0C\u4E00\u7897\u9762\u5403\u5B8C\u4E5F\u4E0D\u803D\u8BEF\u4E0B\u5348\u7684\u56ED\u6797\u3002"
  },
  {
    id: "spot-yabao",
    spotIds: ["songhelou->yabao"],
    title: "\u54D1\u5DF4\u751F\u714E\uFF1A\u51FA\u9505\u8D81\u70ED\u5403",
    author: "\u59D1\u82CF\u5C0F\u98DF\u5BA2",
    meta: "\u82CF\u5DDE \xB7 \u89C2\u524D\u8857 \xB7 \u5C0F\u5403",
    city: "\u82CF\u5DDE",
    caption: "\u5E95\u8106\u6C41\u591A\uFF0C\u5148\u54AC\u4E2A\u5C0F\u53E3",
    routeNote: "\u7EA6 40 \u5206\u949F \xB7 \u8FB9\u8D70\u8FB9\u5403 \xB7 \u907F\u5F00 12:00 \u9AD8\u5CF0",
    img: "/img/hefang-food.jpg",
    intro: "\u5348\u9910\u9AD8\u5CF0\u6362\u53BB\u54D1\u5DF4\u751F\u714E\uFF0C\u6392\u961F\u6BD4\u8001\u5B57\u53F7\u77ED\uFF0C\u4E00\u5BA2\u751F\u714E\u52A0\u4E00\u7897\u725B\u8089\u7C89\u4E1D\u6C64\u5C31\u662F\u4E00\u987F\u3002",
    body: "\u751F\u714E\u521A\u51FA\u9505\u5E95\u8106\u6C41\u591A\uFF0C\u5148\u54AC\u5C0F\u53E3\u653E\u6C64\uFF0C\u522B\u4E00\u53E3\u54AC\u4E0B\u53BB\u3002\u4E70\u597D\u5E26\u5230\u65C1\u8FB9\u7684\u5C0F\u5DF7\u91CC\u5750\u7740\u5403\uFF0C\u6BD4\u5728\u95E8\u53E3\u6324\u7740\u8212\u670D\u3002\u5403\u5B8C\u5F80\u5E73\u6C5F\u8DEF\u8D70\uFF0C\u6B63\u597D\u63A5\u4E0A\u4E0B\u5348\u7684\u884C\u7A0B\u3002",
    routes: [
      ["\u4E00\u5BA2\u751F\u714E", "\u5E95\u8106\u6C41\u591A\uFF0C\u5148\u54AC\u5C0F\u53E3"],
      ["\u725B\u8089\u7C89\u4E1D\u6C64", "\u914D\u7740\u5403\u4E0D\u4F1A\u592A\u5E72"],
      ["\u5F80\u5E73\u6C5F\u8DEF\u8D70", "\u5341\u5206\u949F\u8DEF\u7A0B\uFF0C\u987A\u8DEF\u6D88\u98DF"]
    ],
    comment: "\u5348\u9910\u9AD8\u5CF0\u6765\u8FD9\u5BB6\u4EBA\u5C11\u5F88\u591A\uFF0C\u751F\u714E\u51FA\u9505\u90A3\u9635\u6700\u9999\u3002"
  },
  {
    id: "spot-pingjiang",
    spotIds: ["pingjiang"],
    title: "\u5E73\u6C5F\u8DEF\uFF1A\u4ECE\u767D\u5854\u4E1C\u8DEF\u6162\u6162\u8D70\u5230\u6447\u57CE\u6865",
    author: "\u59D1\u82CF\u6162\u6E38",
    meta: "\u82CF\u5DDE \xB7 \u53E4\u8857 \xB7 \u6C34\u5DF7",
    city: "\u82CF\u5DDE",
    caption: "\u4E3B\u8857\u5F80\u652F\u5DF7\u62D0\uFF0C\u4EBA\u7ACB\u523B\u5C11\u4E00\u534A",
    routeNote: "\u7EA6 2.5 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5E73\u7F13 \xB7 \u4E0B\u5348\u5230\u508D\u665A",
    img: "/img/canal-wide.jpg",
    intro: "\u5E73\u6C5F\u8DEF\u8981\u6162\u6162\u8D70\uFF0C\u4E3B\u8857\u770B\u6C34\u5DF7\uFF0C\u652F\u5DF7\u91CC\u624D\u662F\u672C\u5730\u4EBA\u7684\u751F\u6D3B\u3002",
    body: "\u4ECE\u767D\u5854\u4E1C\u8DEF\u8FDB\uFF0C\u6CBF\u6CB3\u8D70\u4E00\u6BB5\uFF0C\u8BC4\u5F39\u8336\u9986\u548C\u5C0F\u4E66\u5E97\u90FD\u5728\u652F\u5DF7\u91CC\u3002\u4E0B\u5348\u4E09\u70B9\u540E\u5149\u7EBF\u8F6F\uFF0C\u6865\u5934\u62CD\u7167\u597D\u770B\u3002\u8D70\u5230\u6447\u57CE\u6865\u9644\u8FD1\u6298\u8FD4\uFF0C\u6B63\u597D\u63A5\u665A\u4E0A\u5C71\u5858\u8857\u7684\u706F\u3002",
    routes: [
      ["\u767D\u5854\u4E1C\u8DEF\u5165\u53E3", "\u4ECE\u5317\u5F80\u5357\u8D70\uFF0C\u987A\u8DEF"],
      ["\u652F\u5DF7\u8336\u9986\u4E0E\u4E66\u5E97", "\u4E3B\u8857\u6324\u7684\u65F6\u5019\u5F80\u65C1\u8FB9\u62D0"],
      ["\u6447\u57CE\u6865\u6298\u8FD4", "\u6865\u5934\u62CD\u7167\uFF0C\u508D\u665A\u5149\u7EBF\u6700\u597D"]
    ],
    comment: "\u522B\u53EA\u5728\u4E3B\u8857\u8D70\uFF0C\u5F80\u652F\u5DF7\u62D0\u8FDB\u53BB\u624D\u662F\u771F\u6B63\u7684\u5E73\u6C5F\u8DEF\u3002"
  },
  {
    id: "spot-shantang",
    spotIds: ["shantang"],
    title: "\u4E03\u91CC\u5C71\u5858\uFF1A\u591C\u666F\u4ECE\u6E21\u50E7\u6865\u5F80\u897F",
    author: "\u706F\u5F71",
    meta: "\u82CF\u5DDE \xB7 \u5C71\u5858\u8857 \xB7 \u591C\u6E38",
    city: "\u82CF\u5DDE",
    caption: "\u706F\u7B3C\u4EAE\u8D77\uFF0C\u6CBF\u6CB3\u8D70\u6BD4\u5750\u8239\u81EA\u5728",
    routeNote: "\u591C\u6E38 \xB7 \u7EA6 2 \u5C0F\u65F6 \xB7 18:30 \u540E\u706F\u5168\u4EAE",
    img: "/img/canal-boat.jpg",
    intro: "\u5C71\u5858\u8857\u7684\u706F\u516D\u70B9\u534A\u4EE5\u540E\u5168\u4EAE\uFF0C\u6CBF\u6CB3\u4ECE\u6E21\u50E7\u6865\u5F80\u897F\u8D70\u4E00\u6BB5\uFF0C\u767D\u5929\u7684\u4EBA\u6F6E\u5C31\u6563\u4E86\u3002",
    body: "\u5148\u5728\u6E21\u50E7\u6865\u4E0A\u770B\u4E24\u5CB8\u706F\u7B3C\uFF0C\u518D\u5F80\u897F\u8D70\u5341\u51E0\u5206\u949F\uFF0C\u6E38\u5BA2\u660E\u663E\u5C11\u3002\u60F3\u5750\u6E38\u8239\u53EF\u4EE5\u5728\u8FD9\u91CC\u4E0A\u8239\uFF0C\u4F46\u8D70\u7740\u770B\u66F4\u81EA\u5728\u3002\u4E5D\u70B9\u540E\u6CBF\u6CB3\u5E97\u94FA\u9646\u7EED\u5173\u95E8\uFF0C\u8BB0\u5F97\u7559\u65F6\u95F4\u56DE\u9152\u5E97\u3002",
    routes: [
      ["\u6E21\u50E7\u6865 \xB7 \u770B\u4E24\u5CB8\u706F\u7B3C", "\u6865\u4E0A\u662F\u7B2C\u4E00\u4E2A\u673A\u4F4D"],
      ["\u6CBF\u6CB3\u5F80\u897F\u8D70", "\u5341\u5206\u949F\u540E\u6E38\u5BA2\u660E\u663E\u53D8\u5C11"],
      ["\u6E38\u8239\u6216\u6B65\u884C", "\u60F3\u5750\u8239\u5728\u6865\u8FB9\u7801\u5934\u4E0A\u8239"]
    ],
    comment: "\u4E5D\u70B9\u4EE5\u540E\u5C71\u5858\u8857\u5B89\u9759\u5F88\u591A\uFF0C\u706F\u7B3C\u8FD8\u4EAE\u7740\uFF0C\u8D70\u7740\u6700\u8212\u670D\u3002"
  },
  {
    id: "spot-xiyuan",
    spotIds: ["xiyuan"],
    title: "\u897F\u56ED\u5BFA\uFF1A\u7D20\u9762\u4E0E\u9E3D\u5B50",
    author: "\u7D20\u9762\u4E00\u7897",
    meta: "\u82CF\u5DDE \xB7 \u5BFA\u5E99 \xB7 \u7D20\u9762",
    city: "\u82CF\u5DDE",
    caption: "\u9762\u5728\u5BFA\u91CC\u5403\uFF0C\u9E3D\u5B50\u5728\u9662\u5B50\u91CC\u7B49",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u5348\u9910 \xB7 \u5EFA\u8BAE 12:00 \u524D",
    img: "/img/lingyin-hall.jpg",
    intro: "\u897F\u56ED\u5BFA\u7684\u7D20\u9762\u662F\u82CF\u5DDE\u672C\u5730\u4EBA\u4E5F\u4F1A\u4E13\u7A0B\u6765\u5403\u7684\u4E00\u7897\uFF0C\u987A\u8DEF\u8FD8\u80FD\u5582\u5582\u9662\u5B50\u91CC\u7684\u9E3D\u5B50\u3002",
    body: "\u8FDB\u95E8\u5148\u4E70\u9762\u7B79\uFF0C\u7D20\u9762\u6D47\u5934\u6709\u9999\u83C7\u548C\u7B0B\u7247\uFF0C\u6C64\u5934\u6E05\u751C\u3002\u5403\u5B8C\u5728\u9662\u91CC\u8D70\u4E00\u5708\uFF0C\u9E3D\u5B50\u4E0D\u6015\u4EBA\u3002\u4ECE\u897F\u56ED\u5BFA\u5230\u5BD2\u5C71\u5BFA\u6B65\u884C\u5341\u51E0\u5206\u949F\uFF0C\u4E0B\u5348\u7684\u884C\u7A0B\u63A5\u5F97\u5F88\u987A\u3002",
    routes: [
      ["\u7D20\u9762 \xB7 \u9999\u83C7\u7B0B\u7247", "\u5148\u4E70\u9762\u7B79\uFF0C\u7A97\u53E3\u53D6\u9762"],
      ["\u9662\u5B50\u91CC\u7684\u9E3D\u5B50", "\u5582\u98DF\u522B\u8FFD\u7740\u8DD1"],
      ["\u6B65\u884C\u53BB\u5BD2\u5C71\u5BFA", "\u5341\u51E0\u5206\u949F\uFF0C\u4E0D\u7528\u6253\u8F66"]
    ],
    comment: "\u8FD9\u7897\u7D20\u9762\u6BD4\u60F3\u8C61\u4E2D\u597D\u5403\uFF0C\u6C64\u5934\u6E05\u751C\uFF0C\u5403\u5B8C\u8FD8\u80FD\u5582\u9E3D\u5B50\u3002"
  },
  {
    id: "spot-hanshan",
    spotIds: ["hanshan"],
    title: "\u5BD2\u5C71\u5BFA\uFF1A\u949F\u58F0\u4E0E\u67AB\u6865",
    author: "\u59D1\u82CF\u6162\u6E38",
    meta: "\u82CF\u5DDE \xB7 \u5BFA\u5E99 \xB7 \u4EBA\u6587",
    city: "\u82CF\u5DDE",
    caption: "\u949F\u697C\u4E0A\u770B\u8FD0\u6CB3\uFF0C\u522B\u9519\u8FC7\u53E4\u7891",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u4E0B\u5348\u5408\u9002 \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/lingyin.jpg",
    intro: "\u5BD2\u5C71\u5BFA\u4E0D\u7528\u8D76\uFF0C\u949F\u697C\u3001\u53E4\u7891\u548C\u67AB\u6865\u987A\u7740\u4E00\u5708\u8D70\u4E0B\u6765\u521A\u597D\u4E00\u4E2A\u534A\u5C0F\u65F6\u3002",
    body: "\u4E0B\u5348\u4E24\u70B9\u8FDB\u5BFA\uFF0C\u4EBA\u6BD4\u4E0A\u5348\u5C11\u3002\u949F\u697C\u53EF\u4EE5\u6572\u949F\uFF0C\u7891\u5ECA\u91CC\u7684\u300A\u67AB\u6865\u591C\u6CCA\u300B\u77F3\u523B\u503C\u5F97\u505C\u4E0B\u770B\u770B\u3002\u51FA\u5BFA\u5C31\u662F\u67AB\u6865\u666F\u533A\uFF0C\u508D\u665A\u7684\u8FD0\u6CB3\u8FB9\u5149\u7EBF\u6700\u597D\u3002",
    routes: [
      ["\u949F\u697C \xB7 \u6572\u949F", "\u4E0B\u5348\u4EBA\u5C11\uFF0C\u53EF\u4EE5\u6162\u6162\u7B49"],
      ["\u7891\u5ECA \xB7 \u67AB\u6865\u591C\u6CCA\u77F3\u523B", "\u987A\u8DEF\u770B\uFF0C\u522B\u9519\u8FC7"],
      ["\u51FA\u5BFA\u5230\u67AB\u6865", "\u508D\u665A\u53BB\u8FD0\u6CB3\u8FB9\u770B\u843D\u65E5"]
    ],
    comment: "\u4E0B\u5348\u4E24\u70B9\u540E\u8FDB\u5BFA\u4EBA\u5C11\u5F88\u591A\uFF0C\u949F\u697C\u4E0A\u80FD\u770B\u5230\u8FD0\u6CB3\u3002"
  },
  {
    id: "spot-fengqiao",
    spotIds: ["fengqiao"],
    title: "\u67AB\u6865\u591C\u6CCA\uFF1A\u843D\u65E5\u4E0E\u706F",
    author: "\u706F\u5F71",
    meta: "\u82CF\u5DDE \xB7 \u67AB\u6865 \xB7 \u508D\u665A",
    city: "\u82CF\u5DDE",
    caption: "\u5148\u770B\u843D\u65E5\uFF0C\u518D\u7B49\u6865\u4E0A\u7684\u706F\u4EAE",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 17:00 \u5230 \xB7 \u508D\u665A",
    img: "/img/canal-boat.jpg",
    intro: "\u67AB\u6865\u666F\u533A\u508D\u665A\u6700\u7F8E\uFF0C\u592A\u9633\u843D\u5728\u8FD0\u6CB3\u4E0A\uFF0C\u6865\u4E0A\u7684\u706F\u4E00\u76CF\u76CF\u4EAE\u8D77\u3002",
    body: "\u4E94\u70B9\u524D\u540E\u5230\uFF0C\u5148\u5728\u67AB\u6865\u4E0A\u62CD\u843D\u65E5\uFF0C\u518D\u6CBF\u8FD0\u6CB3\u8D70\u4E00\u6BB5\u3002\u5929\u9ED1\u540E\u6E38\u5BA2\u6563\u53BB\uFF0C\u6865\u5934\u53EA\u5269\u706F\u5F71\uFF0C\u56DE\u7A0B\u6253\u8F66\u4E5F\u65B9\u4FBF\u3002\u79CB\u51AC\u98CE\u5927\uFF0C\u5E26\u4EF6\u5916\u5957\u3002",
    routes: [
      ["\u67AB\u6865 \xB7 \u770B\u843D\u65E5", "\u4E94\u70B9\u524D\u540E\u7684\u5149\u7EBF\u6700\u597D"],
      ["\u6CBF\u8FD0\u6CB3\u8D70\u4E00\u6BB5", "\u706F\u4EAE\u540E\u7279\u522B\u5B89\u9759"],
      ["\u6865\u5934\u6253\u8F66\u56DE\u57CE", "\u5929\u9ED1\u540E\u6E38\u5BA2\u5C11\uFF0C\u8F66\u4E5F\u597D\u53EB"]
    ],
    comment: "\u4E94\u70B9\u53BB\u6B63\u597D\u8D76\u4E0A\u843D\u65E5\uFF0C\u706F\u4EAE\u8D77\u6765\u7684\u65F6\u5019\u4EBA\u5DF2\u7ECF\u6563\u5F97\u5DEE\u4E0D\u591A\u4E86\u3002"
  },
  {
    id: "spot-suzhou-museum",
    spotIds: ["suzhou-museum"],
    title: "\u82CF\u5DDE\u535A\u7269\u9986\uFF1A\u9884\u7EA6\u4E0E\u52A8\u7EBF",
    author: "\u770B\u5C55\u7684\u4EBA",
    meta: "\u82CF\u5DDE \xB7 \u535A\u7269\u9986 \xB7 \u4EBA\u6587",
    city: "\u82CF\u5DDE",
    caption: "\u63D0\u524D\u5728\u516C\u4F17\u53F7\u9884\u7EA6\uFF0C\u4E5D\u70B9\u8FDB\u9986",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u9700\u9884\u7EA6 \xB7 \u5EFA\u8BAE\u4E0A\u5348",
    img: "/img/suzhou.jpg",
    intro: "\u82CF\u535A\u7684\u51E0\u4F55\u56ED\u6797\u672C\u8EAB\u5C31\u662F\u4E00\u4EF6\u5C55\u54C1\uFF0C\u63D0\u524D\u9884\u7EA6\u3001\u4E5D\u70B9\u8FDB\u9986\u80FD\u907F\u5F00\u56E2\u961F\u3002",
    body: "\u5728\u516C\u4F17\u53F7\u63D0\u524D\u9884\u7EA6\uFF0C\u5E26\u8EAB\u4EFD\u8BC1\u6838\u9A8C\u3002\u8FDB\u9986\u5148\u53BB\u4E3B\u5EAD\u9662\u770B\u7247\u77F3\u5047\u5C71\uFF0C\u518D\u6309\u5C55\u5385\u987A\u5E8F\u8D70\uFF0C\u522B\u8D70\u56DE\u5934\u8DEF\u3002\u6587\u521B\u5E97\u5728\u51FA\u53E3\u9644\u8FD1\uFF0C\u901B\u5B8C\u4ECE\u5FE0\u738B\u5E9C\u90A3\u4FA7\u51FA\u6765\u5C31\u662F\u5E73\u6C5F\u8DEF\u3002",
    routes: [
      ["\u516C\u4F17\u53F7\u9884\u7EA6", "\u70ED\u95E8\u65F6\u6BB5\u8981\u63D0\u524D\u4E00\u4E24\u5929"],
      ["\u4E3B\u5EAD\u9662\u4E0E\u7247\u77F3\u5047\u5C71", "\u8FDB\u95E8\u5148\u770B\uFF0C\u5149\u7EBF\u6700\u597D"],
      ["\u6309\u5C55\u5385\u987A\u5E8F\u8D70", "\u51FA\u53E3\u63A5\u6587\u521B\u5E97\uFF0C\u4E0D\u8D70\u56DE\u5934\u8DEF"]
    ],
    comment: "\u4E00\u5B9A\u63D0\u524D\u9884\u7EA6\uFF0C\u73B0\u573A\u57FA\u672C\u7EA6\u4E0D\u5230\uFF1B\u4E5D\u70B9\u8FDB\u9986\u4EBA\u6700\u5C11\u3002"
  },
  {
    id: "spot-shizilin",
    spotIds: ["shizilin"],
    title: "\u72EE\u5B50\u6797\uFF1A\u5047\u5C71\u8FF7\u5BAB",
    author: "\u56ED\u91CC\u6563\u6B65",
    meta: "\u82CF\u5DDE \xB7 \u56ED\u6797 \xB7 \u4EB2\u5B50",
    city: "\u82CF\u5DDE",
    caption: "\u5047\u5C71\u91CC\u5BB9\u6613\u8FF7\u8DEF\uFF0C\u8DDF\u7740\u4EBA\u6D41\u8D70",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u9002\u5408\u4EB2\u5B50 \xB7 \u4E0A\u5348\u5408\u9002",
    img: "/img/zhuozhengyuan.jpg",
    intro: "\u72EE\u5B50\u6797\u7684\u592A\u6E56\u77F3\u5047\u5C71\u50CF\u8FF7\u5BAB\uFF0C\u5B69\u5B50\u7231\u94BB\uFF0C\u5927\u4EBA\u8981\u7559\u70B9\u8010\u5FC3\u3002",
    body: "\u4ECE\u5047\u5C71\u5165\u53E3\u8FDB\u53BB\uFF0C\u5C94\u8DEF\u591A\uFF0C\u8DDF\u7740\u4EBA\u6D41\u8D70\u4E00\u5708\u5C31\u80FD\u51FA\u6765\u3002\u771F\u8DA3\u4EAD\u548C\u95EE\u6885\u9601\u9002\u5408\u6B47\u811A\uFF0C\u770B\u6C60\u5B50\u91CC\u7684\u9C7C\u3002\u51FA\u56ED\u5F80\u5341\u5168\u8857\u65B9\u5411\u8D70\uFF0C\u4E2D\u5348\u6B63\u597D\u5403\u9762\u3002",
    routes: [
      ["\u5047\u5C71\u8FF7\u5BAB", "\u8DDF\u7740\u4EBA\u6D41\u8D70\uFF0C\u522B\u786C\u94BB\u5C94\u8DEF"],
      ["\u771F\u8DA3\u4EAD\u6B47\u811A", "\u770B\u6C60\u5B50\u91CC\u7684\u9C7C"],
      ["\u51FA\u56ED\u5F80\u5341\u5168\u8857", "\u6B65\u884C\u5341\u6765\u5206\u949F\u53BB\u5403\u9762"]
    ],
    comment: "\u5047\u5C71\u771F\u7684\u4F1A\u8FF7\u8DEF\uFF0C\u5E26\u5C0F\u5B69\u73A9\u5F97\u5F88\u5F00\u5FC3\uFF0C\u5927\u4EBA\u522B\u6025\u7740\u8D76\u8DEF\u3002"
  },
  {
    id: "spot-shiquanjie",
    spotIds: ["shiquanjie"],
    title: "\u5341\u5168\u8857\uFF1A\u82CF\u5F0F\u9762\u4E0E\u5496\u5561",
    author: "\u59D1\u82CF\u5C0F\u98DF\u5BA2",
    meta: "\u82CF\u5DDE \xB7 \u5341\u5168\u8857 \xB7 \u7F8E\u98DF",
    city: "\u82CF\u5DDE",
    caption: "\u9762\u9986\u548C\u5496\u5561\u9986\u6328\u7740\uFF0C\u6311\u4E00\u5BB6\u5750\u4E0B",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u5348\u9910\u4E0E\u6563\u6B65 \xB7 \u4E0B\u5348\u5408\u9002",
    img: "/img/hefang.jpg",
    intro: "\u5341\u5168\u8857\u4E0D\u53EA\u662F\u4E00\u6761\u7F8E\u98DF\u8857\uFF0C\u8001\u9762\u9986\u3001\u5496\u5561\u9986\u548C\u65E7\u4E66\u5E97\u6328\u7740\u5F00\uFF0C\u8FB9\u8D70\u8FB9\u6311\u3002",
    body: "\u4E2D\u5348\u5148\u5403\u4E00\u7897\u82CF\u5F0F\u9762\uFF0C\u4E0B\u5348\u6CBF\u8857\u901B\u5496\u5561\u9986\u548C\u65E7\u4E66\u5E97\u3002\u8857\u9053\u4E0D\u957F\uFF0C\u6162\u6162\u8D70\u4E00\u4E2A\u5C0F\u65F6\u5C31\u80FD\u5230\u5934\u3002\u5F80\u897F\u8D70\u5C31\u662F\u7F51\u5E08\u56ED\uFF0C\u508D\u665A\u63A5\u591C\u82B1\u56ED\u6B63\u597D\u3002",
    routes: [
      ["\u4E00\u7897\u82CF\u5F0F\u9762", "\u7EA2\u6C64\u767D\u6C64\u6309\u53E3\u5473\u9009"],
      ["\u5496\u5561\u9986\u4E0E\u65E7\u4E66\u5E97", "\u4E0B\u5348\u6162\u6162\u901B"],
      ["\u5F80\u7F51\u5E08\u56ED\u8D70", "\u5341\u6765\u5206\u949F\u63A5\u591C\u82B1\u56ED"]
    ],
    comment: "\u8FD9\u6761\u8857\u9002\u5408\u6162\u6162\u901B\uFF0C\u9762\u9986\u548C\u5496\u5561\u5E97\u90FD\u503C\u5F97\u505C\u4E0B\u6765\u3002"
  },
  {
    id: "spot-wangshiyuan",
    spotIds: ["wangshiyuan"],
    title: "\u7F51\u5E08\u56ED\uFF1A\u5C0F\u5DE7\u7684\u591C\u82B1\u56ED",
    author: "\u56ED\u91CC\u6563\u6B65",
    meta: "\u82CF\u5DDE \xB7 \u56ED\u6797 \xB7 \u591C\u6E38",
    city: "\u82CF\u5DDE",
    caption: "\u56ED\u5B50\u4E0D\u5927\uFF0C\u591C\u82B1\u56ED\u7684\u706F\u5F88\u503C",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u591C\u82B1\u56ED \xB7 \u508D\u665A\u5408\u9002",
    img: "/img/liuyuan.jpg",
    intro: "\u7F51\u5E08\u56ED\u662F\u82CF\u5DDE\u56ED\u6797\u91CC\u7684\u5C0F\u5DE7\u5178\u8303\uFF0C\u591C\u82B1\u56ED\u5F00\u653E\u65F6\u706F\u5149\u548C\u8BC4\u5F39\u90FD\u503C\u5F97\u770B\u3002",
    body: "\u4E94\u70B9\u524D\u540E\u8FDB\u56ED\uFF0C\u5148\u8D70\u4E00\u5708\u770B\u6BBF\u6625\u7C03\u548C\u6708\u5230\u98CE\u6765\u4EAD\u3002\u5929\u9ED1\u540E\u706F\u4EAE\u8D77\u6765\uFF0C\u56ED\u5B50\u91CC\u6709\u8BC4\u5F39\u548C\u6606\u66F2\u5C0F\u6BB5\uFF0C\u8DDF\u7740\u58F0\u97F3\u8D70\u3002\u56ED\u5B50\u4E0D\u5927\uFF0C\u4E24\u5C0F\u65F6\u521A\u597D\u3002",
    routes: [
      ["\u6BBF\u6625\u7C03", "\u5C0F\u800C\u7CBE\u81F4\uFF0C\u5148\u770B\u8FD9\u91CC"],
      ["\u6708\u5230\u98CE\u6765\u4EAD", "\u508D\u665A\u5149\u7EBF\u6700\u597D"],
      ["\u591C\u82B1\u56ED \xB7 \u8BC4\u5F39", "\u5929\u9ED1\u540E\u8DDF\u7740\u58F0\u97F3\u8D70"]
    ],
    comment: "\u591C\u82B1\u56ED\u7684\u706F\u548C\u8BC4\u5F39\u90FD\u522B\u9519\u8FC7\uFF0C\u56ED\u5B50\u5C0F\uFF0C\u4E24\u5C0F\u65F6\u521A\u597D\u8D70\u5B8C\u3002"
  },
  {
    id: "spot-tongli",
    spotIds: ["tongli"],
    title: "\u540C\u91CC\u53E4\u9547\uFF1A\u4E0A\u5348\u8FDB\u9547\u4EBA\u6700\u5C11",
    author: "\u6C34\u4E61\u6162\u8D70",
    meta: "\u82CF\u5DDE \xB7 \u540C\u91CC \xB7 \u53E4\u9547",
    city: "\u82CF\u5DDE",
    caption: "\u5148\u770B\u4E09\u6865\uFF0C\u518D\u901B\u9000\u601D\u56ED",
    routeNote: "\u7EA6 2.5 \u5C0F\u65F6 \xB7 \u4E0A\u5348\u5408\u9002 \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/canal-boat.jpg",
    intro: "\u540C\u91CC\u79BB\u82CF\u5DDE\u57CE\u534A\u5C0F\u65F6\uFF0C\u4E0A\u5348\u8FDB\u9547\u6E38\u5BA2\u8FD8\u6CA1\u5230\uFF0C\u9752\u77F3\u677F\u548C\u6CB3\u57E0\u5934\u90FD\u662F\u5B89\u9759\u7684\u3002",
    body: "\u4ECE\u53E4\u9547\u724C\u574A\u8FDB\uFF0C\u5148\u6CBF\u6CB3\u8D70\u5230\u4E09\u6865\uFF0C\u518D\u901B\u9000\u601D\u56ED\u3002\u4E0A\u5348\u5149\u7EBF\u659C\uFF0C\u6C34\u9762\u4E0A\u5F88\u5E72\u51C0\u3002\u4E2D\u5348\u5728\u9547\u4E0A\u5403\u72B6\u5143\u8E44\uFF0C\u4E0B\u5348\u901B\u5B8C\u6B63\u597D\u56DE\u57CE\u3002",
    routes: [
      ["\u724C\u574A\u8FDB\u9547", "\u4E0A\u5348\u6E38\u5BA2\u5C11\uFF0C\u5148\u8D70\u4E3B\u8857"],
      ["\u4E09\u6865 \xB7 \u6CB3\u57E0\u5934", "\u6865\u4E0A\u770B\u6C34\u5DF7\u6700\u5B8C\u6574"],
      ["\u9000\u601D\u56ED", "\u5148\u770B\u56ED\u6797\u518D\u770B\u6C34\u5DF7"]
    ],
    comment: "\u4E0A\u5348\u53BB\u540C\u91CC\u771F\u7684\u5B89\u9759\uFF0C\u4E09\u6865\u90A3\u4E00\u6BB5\u51E0\u4E4E\u6CA1\u4EBA\u3002"
  },
  {
    id: "spot-zhuangyuan",
    spotIds: ["zhuangyuan"],
    title: "\u72B6\u5143\u8E44\uFF1A\u540C\u91CC\u5348\u9910",
    author: "\u6C34\u4E61\u6162\u8D70",
    meta: "\u82CF\u5DDE \xB7 \u540C\u91CC \xB7 \u7F8E\u98DF",
    city: "\u82CF\u5DDE",
    caption: "\u7096\u5F97\u9165\u70C2\uFF0C\u914D\u7C73\u996D\u521A\u597D",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u5348\u9910 \xB7 \u9547\u4E0A\u8001\u5E97",
    img: "/img/hefang-food.jpg",
    intro: "\u540C\u91CC\u7684\u72B6\u5143\u8E44\u662F\u9547\u4E0A\u7684\u62DB\u724C\uFF0C\u7EA2\u4EAE\u9165\u70C2\uFF0C\u914D\u4E00\u7897\u7C73\u996D\u548C\u65F6\u852C\u5C31\u591F\u3002",
    body: "\u53E4\u9547\u4E3B\u8857\u4E0A\u7684\u8001\u5E97\u90FD\u6709\u72B6\u5143\u8E44\uFF0C\u6311\u4EBA\u591A\u7684\u4E00\u5BB6\u8FDB\u3002\u8E44\u9AC8\u7096\u5F97\u8F6F\u7CEF\uFF0C\u4E24\u4EBA\u5206\u4E00\u4EFD\u521A\u597D\uFF0C\u518D\u70B9\u4E00\u4E2A\u82A1\u5B9E\u7CD5\u5F53\u751C\u70B9\u3002\u5403\u5B8C\u5F80\u9000\u601D\u56ED\u8D70\uFF0C\u5341\u5206\u949F\u5C31\u5230\u3002",
    routes: [
      ["\u72B6\u5143\u8E44", "\u4E24\u4EBA\u4E00\u4EFD\uFF0C\u9165\u70C2\u4E0B\u996D"],
      ["\u82A1\u5B9E\u7CD5", "\u5F53\u751C\u70B9\uFF0C\u751C\u800C\u4E0D\u817B"],
      ["\u5F80\u9000\u601D\u56ED\u8D70", "\u996D\u540E\u5341\u5206\u949F\u5230\u56ED\u95E8\u53E3"]
    ],
    comment: "\u4E24\u4E2A\u4EBA\u70B9\u4E00\u4EFD\u8E44\u9AC8\u5C31\u591F\u4E86\uFF0C\u5403\u5B8C\u6B63\u597D\u53BB\u9000\u601D\u56ED\u3002"
  },
  {
    id: "spot-tuisiyuan",
    spotIds: ["tuisiyuan"],
    title: "\u9000\u601D\u56ED\uFF1A\u6C34\u4E61\u91CC\u7684\u7CBE\u81F4\u56ED\u6797",
    author: "\u56ED\u91CC\u6563\u6B65",
    meta: "\u82CF\u5DDE \xB7 \u540C\u91CC \xB7 \u56ED\u6797",
    city: "\u82CF\u5DDE",
    caption: "\u56ED\u5B50\u8D34\u6C34\u800C\u5EFA\uFF0C\u590F\u5929\u6700\u51C9\u5FEB",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u4E0B\u5348\u5408\u9002 \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/suzhou.jpg",
    intro: "\u9000\u601D\u56ED\u8D34\u6C34\u800C\u5EFA\uFF0C\u662F\u6C5F\u5357\u56ED\u6797\u91CC\u5C11\u89C1\u7684\u6A2A\u5411\u5E03\u5C40\uFF0C\u590F\u5929\u5728\u56ED\u91CC\u5F88\u51C9\u5FEB\u3002",
    body: "\u8FDB\u56ED\u5148\u6CBF\u6C34\u5ECA\u8D70\uFF0C\u518D\u770B\u95F9\u7EA2\u4E00\u8238\u548C\u83F0\u96E8\u751F\u51C9\u3002\u56ED\u5B50\u4E0D\u5927\uFF0C\u6162\u6162\u770B\u4E00\u4E2A\u534A\u5C0F\u65F6\u591F\u3002\u4E0B\u5348\u5149\u7EBF\u4ECE\u6C34\u9762\u53CD\u4E0A\u6765\uFF0C\u62CD\u7167\u5F88\u67D4\u548C\u3002",
    routes: [
      ["\u6C34\u5ECA", "\u6CBF\u6C34\u8D70\u4E00\u5708\uFF0C\u5148\u770B\u5E03\u5C40"],
      ["\u95F9\u7EA2\u4E00\u8238", "\u6C34\u69AD\u91CC\u5750\u4E00\u4F1A\u513F"],
      ["\u83F0\u96E8\u751F\u51C9", "\u56ED\u5B50\u6DF1\u5904\u6700\u5B89\u9759"]
    ],
    comment: "\u8D34\u7740\u6C34\u5EFA\u7684\u56ED\u5B50\u5F88\u7279\u522B\uFF0C\u4E0B\u5348\u5750\u5728\u6C34\u69AD\u91CC\u4E0D\u60F3\u8D70\u3002"
  },
  {
    id: "spot-sanqiao",
    spotIds: ["sanqiao"],
    title: "\u540C\u91CC\u4E09\u6865\uFF1A\u508D\u665A\u7684\u6C34\u5DF7",
    author: "\u6C34\u4E61\u6162\u8D70",
    meta: "\u82CF\u5DDE \xB7 \u540C\u91CC \xB7 \u508D\u665A",
    city: "\u82CF\u5DDE",
    caption: "\u4E09\u5EA7\u6865\u8FDE\u7740\u8D70\uFF0C\u706F\u4EAE\u524D\u6700\u5B89\u9759",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u508D\u665A \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/canal-wide.jpg",
    intro: "\u592A\u5E73\u6865\u3001\u5409\u5229\u6865\u3001\u957F\u5E86\u6865\u4E09\u6865\u6328\u7740\uFF0C\u508D\u665A\u6E38\u5BA2\u6563\u4E86\uFF0C\u6C34\u5DF7\u53EA\u5269\u6447\u6A79\u58F0\u3002",
    body: "\u5148\u5728\u6865\u5934\u770B\u6447\u6A79\u8239\u8FC7\u6865\u6D1E\uFF0C\u518D\u6CBF\u6CB3\u8D70\u4E00\u6BB5\u3002\u5929\u5FEB\u9ED1\u65F6\u706F\u7B3C\u4EAE\u8D77\u6765\uFF0C\u6C34\u9762\u6709\u706F\u5F71\u3002\u56DE\u7A0B\u4ECE\u53E4\u9547\u724C\u574A\u51FA\uFF0C\u9547\u4E0A\u9910\u9986\u8FD8\u5F00\u7740\u3002",
    routes: [
      ["\u4E09\u6865\u6865\u5934", "\u770B\u6447\u6A79\u8239\u8FC7\u6865\u6D1E"],
      ["\u6CBF\u6CB3\u6563\u6B65", "\u508D\u665A\u6E38\u5BA2\u5C11\uFF0C\u6C34\u58F0\u6E05\u695A"],
      ["\u724C\u574A\u51FA\u9547", "\u56DE\u57CE\u524D\u518D\u5403\u4E00\u7897\u9984\u9968"]
    ],
    comment: "\u508D\u665A\u7684\u4E09\u6865\u6700\u5B89\u9759\uFF0C\u6C34\u9762\u4E0A\u53EA\u5269\u4E0B\u6447\u6A79\u7684\u58F0\u97F3\u3002"
  },
  // ---------- 重庆 ----------
  {
    id: "spot-jiefangbei",
    spotIds: ["jiefangbei"],
    title: "\u89E3\u653E\u7891\uFF1A\u5C71\u57CE\u7684\u4E2D\u5FC3",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u5730\u6807",
    city: "\u91CD\u5E86",
    caption: "\u5148\u53BB\u7891\u4E0B\u6253\u5361\uFF0C\u518D\u5F80\u6B65\u884C\u8857\u91CC\u901B",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u6B65\u884C\u5E73\u7F13 \xB7 \u4E0A\u5348\u5408\u9002",
    img: "/img/kuanzhai.jpg",
    intro: "\u89E3\u653E\u7891\u662F\u5C71\u57CE\u7684\u4E2D\u5FC3\uFF0C\u7891\u4E0B\u6253\u5361\u4E4B\u540E\u5F80\u6B65\u884C\u8857\u91CC\u8D70\uFF0C\u8001\u5B57\u53F7\u548C\u5C0F\u5403\u90FD\u5728\u8FD9\u7247\u3002",
    body: "\u4E0A\u5348\u4E5D\u70B9\u534A\u524D\u540E\u4EBA\u8FD8\u4E0D\u7B97\u591A\uFF0C\u5148\u5230\u7891\u4E0B\u62CD\u4E00\u5F20\uFF0C\u518D\u6CBF\u6B65\u884C\u8857\u5F80\u516B\u4E00\u8DEF\u8D70\u3002\u5F80\u56DB\u5468\u770B\u90FD\u662F\u9AD8\u697C\uFF0C\u4F46\u62D0\u8FDB\u652F\u8DEF\u5C31\u662F\u722C\u5761\u7684\u8001\u5DF7\u3002\u901B\u4E00\u4E2A\u534A\u5C0F\u65F6\u540E\u53BB\u4F69\u59D0\u706B\u9505\uFF0C\u6B65\u884C\u5341\u6765\u5206\u949F\u3002",
    routes: [
      ["\u7891\u4E0B\u6253\u5361", "\u4E0A\u5348\u4EBA\u5C11\uFF0C\u62CD\u51FA\u6765\u5E72\u51C0"],
      ["\u516B\u4E00\u8DEF\u5C0F\u5403\u8857", "\u5F80\u652F\u8DEF\u8D70\uFF0C\u522B\u53EA\u5728\u4E3B\u8857"],
      ["\u6B65\u884C\u53BB\u4F69\u59D0", "\u5341\u6765\u5206\u949F\uFF0C\u6B63\u597D\u8D76\u4E0A\u5348\u9910"]
    ],
    comment: "\u89E3\u653E\u7891\u672C\u8EAB\u4E0D\u5927\uFF0C\u5F80\u5468\u8FB9\u652F\u8DEF\u8D70\u624D\u6709\u610F\u601D\u3002"
  },
  {
    id: "spot-peijie",
    spotIds: ["peijie"],
    title: "\u73EE\u59D0\u8001\u706B\u9505\uFF1A\u4E5D\u5BAB\u683C\u600E\u4E48\u70B9",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u91CD\u5E86 \xB7 \u89E3\u653E\u7891 \xB7 \u706B\u9505",
    city: "\u91CD\u5E86",
    caption: "\u63D0\u524D\u53D6\u53F7\uFF0C\u5341\u4E00\u70B9\u534A\u524D\u5165\u5EA7",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u4EBA\u5747 120 \xB7 \u907F\u5F00 11:30 \u9AD8\u5CF0",
    img: "/img/chengdu-food.jpg",
    intro: "\u4F69\u59D0\u8001\u706B\u9505\u662F\u91CD\u5E86\u7684\u4E5D\u5BAB\u683C\u8001\u5E97\uFF0C\u6BDB\u809A\u3001\u9EC4\u5589\u548C\u9E2D\u80A0\u662F\u5FC5\u70B9\u3002",
    body: "\u5341\u4E00\u70B9\u534A\u524D\u5230\u4E0D\u7528\u7B49\u4F4D\uFF0C\u5148\u53BB\u53D6\u53F7\u518D\u901B\u9644\u8FD1\u3002\u9505\u5E95\u9009\u4E2D\u8FA3\u5C31\u591F\uFF0C\u6BDB\u809A\u4E03\u4E0A\u516B\u4E0B\uFF0C\u9E2D\u80A0\u70EB\u5377\u5C31\u635E\u3002\u4E24\u4E2A\u4EBA\u70B9\u4E09\u8364\u4E24\u7D20\u521A\u597D\uFF0C\u5403\u5B8C\u6B65\u884C\u53BB\u674E\u5B50\u575D\u6B63\u597D\u6D88\u98DF\u3002",
    routes: [
      ["\u4E5D\u5BAB\u683C\u9505\u5E95", "\u4E2D\u8FA3\u5C31\u591F\uFF0C\u8D8A\u716E\u8D8A\u8FA3"],
      ["\u6BDB\u809A\u4E0E\u9E2D\u80A0", "\u4E03\u4E0A\u516B\u4E0B\uFF0C\u70EB\u5377\u5C31\u635E"],
      ["\u63D0\u524D\u53D6\u53F7", "\u5341\u4E00\u70B9\u534A\u524D\u57FA\u672C\u4E0D\u7528\u7B49"]
    ],
    comment: "\u4F69\u59D0\u4E00\u5B9A\u8981\u63D0\u524D\u53D6\u53F7\uFF0C\u5341\u4E00\u70B9\u534A\u524D\u5230\u57FA\u672C\u4E0D\u7528\u7B49\u3002"
  },
  {
    id: "spot-zhouxiong",
    spotIds: ["peijie->zhouxiong"],
    title: "\u5468\u5E08\u5144\u5927\u5200\u8170\u7247\u706B\u9505\uFF1A\u6362\u5E97\u4E5F\u4E0D\u5C06\u5C31",
    author: "\u5403\u8D27\u963F\u54F2",
    meta: "\u91CD\u5E86 \xB7 \u89E3\u653E\u7891 \xB7 \u706B\u9505",
    city: "\u91CD\u5E86",
    caption: "\u8170\u7247\u73B0\u5207\u73B0\u6DAE\uFF0C\u7B49\u4F4D\u6BD4\u4F69\u59D0\u77ED",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u6362\u5E97\u9996\u9009 \xB7 \u5C11\u7B49\u4F4D\u7EA6 35 \u5206\u949F",
    img: "/img/chengdu-food.jpg",
    intro: "\u4F69\u59D0\u6392\u961F\u592A\u4E45\u65F6\uFF0C\u5468\u5E08\u5144\u662F\u9644\u8FD1\u6B65\u884C\u516B\u5206\u949F\u7684\u66FF\u4EE3\uFF0C\u5927\u5200\u8170\u7247\u73B0\u5207\u73B0\u6DAE\u3002",
    body: "\u8170\u7247\u5207\u5F97\u8584\uFF0C\u4E0B\u9505\u5341\u79D2\u5C31\u591F\uFF0C\u914D\u5E72\u789F\u6700\u9999\u3002\u9505\u5E95\u548C\u4F69\u59D0\u76F8\u8FD1\uFF0C\u8FA3\u5EA6\u4E5F\u53EF\u4EE5\u8C03\u3002\u8D70\u8DEF\u516B\u5206\u949F\uFF0C\u5403\u5B8C\u53BB\u674E\u5B50\u575D\u7684\u65F6\u95F4\u4E00\u70B9\u4E0D\u803D\u8BEF\u3002",
    routes: [
      ["\u5927\u5200\u8170\u7247", "\u73B0\u5207\u73B0\u6DAE\uFF0C\u5341\u79D2\u5C31\u591F"],
      ["\u5E72\u789F\u4E0E\u6CB9\u789F", "\u8170\u7247\u914D\u5E72\u789F\u66F4\u9999"],
      ["\u6B65\u884C\u53BB\u674E\u5B50\u575D", "\u5403\u5B8C\u6B63\u597D\u51FA\u53D1"]
    ],
    comment: "\u6362\u4E86\u8FD9\u5BB6\u7B49\u4F4D\u77ED\u5F88\u591A\uFF0C\u8170\u7247\u73B0\u5207\u786E\u5B9E\u65B0\u9C9C\u3002"
  },
  {
    id: "spot-liziba",
    spotIds: ["liziba"],
    title: "\u674E\u5B50\u575D\u8F7B\u8F68\u7A7F\u697C\uFF1A\u7B49\u4E00\u8D9F\u8F66",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u6253\u5361",
    city: "\u91CD\u5E86",
    caption: "\u5728\u89C2\u666F\u5E73\u53F0\u7B49\uFF0C\u522B\u7AD9\u5230\u9A6C\u8DEF\u4E2D\u95F4",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u89C2\u666F\u5E73\u53F0 \xB7 \u4E0B\u5348\u5408\u9002",
    img: "/img/kuanzhai.jpg",
    intro: "\u674E\u5B50\u575D\u7684\u8F7B\u8F68\u4ECE\u697C\u91CC\u7A7F\u51FA\u6765\uFF0C\u89C2\u666F\u5E73\u53F0\u80FD\u770B\u5230\u5B8C\u6574\u7684\u4E00\u6BB5\u3002",
    body: "\u4ECE\u89E3\u653E\u7891\u8FC7\u53BB\u6253\u8F66\u5341\u51E0\u5206\u949F\uFF0C\u5230\u89C2\u666F\u5E73\u53F0\u7B49\u5C31\u884C\u3002\u8F7B\u8F68\u4E24\u4E09\u5206\u949F\u4E00\u8D9F\uFF0C\u7AD9\u5728\u5E73\u53F0\u4E2D\u95F4\u504F\u53F3\u7684\u4F4D\u7F6E\u62CD\u5F97\u6700\u5168\u3002\u770B\u5B8C\u53EF\u4EE5\u6CBF\u6C5F\u8FB9\u8D70\u4E00\u6BB5\uFF0C\u518D\u53BB\u9E45\u5CAD\u4E8C\u5382\u3002",
    routes: [
      ["\u89C2\u666F\u5E73\u53F0", "\u4E2D\u95F4\u504F\u53F3\u7684\u4F4D\u7F6E\u6700\u597D\u62CD"],
      ["\u7B49\u4E00\u8D9F\u7A7F\u697C", "\u4E24\u4E09\u5206\u949F\u4E00\u8D9F\uFF0C\u4E0D\u7528\u6025"],
      ["\u6CBF\u6C5F\u8D70\u53BB\u9E45\u5CAD", "\u987A\u8DEF\u770B\u6C5F\u666F"]
    ],
    comment: "\u7AD9\u5728\u89C2\u666F\u5E73\u53F0\u4E2D\u95F4\u504F\u53F3\u62CD\u5F97\u6700\u5168\uFF0C\u522B\u6324\u5230\u9A6C\u8DEF\u4E2D\u95F4\u53BB\u3002"
  },
  {
    id: "spot-erling",
    spotIds: ["erling"],
    title: "\u9E45\u5CAD\u4E8C\u5382\uFF1A\u8001\u5382\u623F\u4E0E\u4E24\u6C5F",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u6587\u521B",
    city: "\u91CD\u5E86",
    caption: "\u508D\u665A\u4E0A\u5929\u53F0\uFF0C\u770B\u4E24\u6C5F\u7684\u706F\u4EAE\u8D77\u6765",
    routeNote: "\u7EA6 2.5 \u5C0F\u65F6 \xB7 \u508D\u665A \xB7 \u5929\u53F0\u89C6\u91CE\u6700\u597D",
    img: "/img/hefang-craft.jpg",
    intro: "\u9E45\u5CAD\u4E8C\u5382\u662F\u8001\u5382\u623F\u6539\u7684\u6587\u521B\u56ED\uFF0C\u508D\u665A\u7684\u5929\u53F0\u80FD\u770B\u5230\u4E24\u6C5F\u548C\u6E1D\u4E2D\u7684\u706F\u3002",
    body: "\u4E0B\u5348\u4E94\u70B9\u524D\u540E\u5230\uFF0C\u5148\u5728\u56ED\u5B50\u91CC\u901B\u5C0F\u5E97\u548C\u5496\u5561\u9986\uFF0C\u508D\u665A\u4E0A\u5929\u53F0\u3002\u5929\u53F0\u6709\u89C2\u666F\u5E73\u53F0\uFF0C\u80FD\u770B\u5230\u5609\u9675\u6C5F\u548C\u957F\u6C5F\u4EA4\u6C47\u7684\u65B9\u5411\u3002\u98CE\u5927\uFF0C\u5E26\u4EF6\u5916\u5957\u3002\u5929\u9ED1\u540E\u6253\u8F66\u4E0B\u5C71\u6BD4\u8F83\u65B9\u4FBF\u3002",
    routes: [
      ["\u56ED\u5B50\u91CC\u7684\u6587\u521B\u5C0F\u5E97", "\u4E0B\u5348\u5148\u901B\uFF0C\u4E0D\u8D76\u65F6\u95F4"],
      ["\u5929\u53F0 \xB7 \u4E24\u6C5F\u89C6\u91CE", "\u508D\u665A\u706F\u4EAE\u8D77\u65F6\u6700\u597D\u770B"],
      ["\u5C71\u811A\u6253\u8F66", "\u5929\u9ED1\u540E\u4E0B\u5C71\uFF0C\u522B\u8D70\u5761\u8DEF"]
    ],
    comment: "\u508D\u665A\u7684\u5929\u53F0\u771F\u7684\u503C\u5F97\u7B49\uFF0C\u4E24\u6C5F\u7684\u706F\u4EAE\u8D77\u6765\u90A3\u4E00\u523B\u5F88\u9707\u3002"
  },
  {
    id: "spot-ciqikou",
    spotIds: ["ciqikou"],
    title: "\u78C1\u5668\u53E3\u53E4\u9547\uFF1A\u4E3B\u8857\u5F80\u652F\u5DF7\u62D0",
    author: "\u4E00\u7897\u5C0F\u9762",
    meta: "\u91CD\u5E86 \xB7 \u6C99\u576A\u575D \xB7 \u53E4\u9547",
    city: "\u91CD\u5E86",
    caption: "\u4E0A\u5348\u8FDB\u9547\uFF0C\u9648\u9EBB\u82B1\u521A\u51FA\u9505",
    routeNote: "\u7EA6 2.5 \u5C0F\u65F6 \xB7 \u4E0A\u5348\u5408\u9002 \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/hefang.jpg",
    intro: "\u78C1\u5668\u53E3\u4E3B\u8857\u4EBA\u591A\uFF0C\u5F80\u652F\u5DF7\u62D0\u8FDB\u53BB\u624D\u662F\u8001\u91CD\u5E86\u7684\u6837\u5B50\u3002",
    body: "\u4E0A\u5348\u4E5D\u70B9\u534A\u5230\uFF0C\u4E3B\u8857\u7684\u9648\u9EBB\u82B1\u521A\u51FA\u9505\uFF0C\u4E70\u4E00\u5C0F\u888B\u8FB9\u8D70\u8FB9\u5403\u3002\u5F80\u5B9D\u8F6E\u5BFA\u65B9\u5411\u7684\u652F\u5DF7\u62D0\uFF0C\u9752\u77F3\u677F\u548C\u540A\u811A\u697C\u90FD\u5B89\u9759\u3002\u4E2D\u5348\u5728\u9547\u4E0A\u5403\u9E21\u6742\uFF0C\u53E4\u9547\u7684\u9E21\u6742\u9505\u5F00\u80C3\u3002",
    routes: [
      ["\u4E3B\u8857 \xB7 \u9648\u9EBB\u82B1", "\u4E0A\u5348\u521A\u51FA\u9505\uFF0C\u4E70\u5C0F\u888B"],
      ["\u5B9D\u8F6E\u5BFA\u65B9\u5411\u652F\u5DF7", "\u4EBA\u5C11\uFF0C\u540A\u811A\u697C\u90FD\u5728\u91CC\u9762"],
      ["\u53E4\u9547\u9E21\u6742\u5348\u9910", "\u9178\u8FA3\u5F00\u80C3\uFF0C\u4E24\u4EBA\u4E00\u9505"]
    ],
    comment: "\u5F80\u652F\u5DF7\u62D0\u8FDB\u53BB\u4E4B\u540E\u4EBA\u4E00\u4E0B\u5B50\u5C11\u4E86\uFF0C\u53E4\u9547\u7684\u5473\u9053\u624D\u51FA\u6765\u3002"
  },
  {
    id: "spot-ciqikou-lunch",
    spotIds: ["ciqikou-lunch"],
    title: "\u53E4\u9547\u9E21\u6742\uFF1A\u78C1\u5668\u53E3\u7684\u5348\u9910",
    author: "\u4E00\u7897\u5C0F\u9762",
    meta: "\u91CD\u5E86 \xB7 \u78C1\u5668\u53E3 \xB7 \u7F8E\u98DF",
    city: "\u91CD\u5E86",
    caption: "\u4E00\u9505\u9E21\u6742\u914D\u7C73\u996D\uFF0C\u9178\u8FA3\u4E0B\u996D",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u5348\u9910 \xB7 \u9547\u4E0A\u8001\u5E97",
    img: "/img/hefang-food.jpg",
    intro: "\u78C1\u5668\u53E3\u7684\u9E21\u6742\u9505\u662F\u9547\u4E0A\u7684\u62DB\u724C\uFF0C\u9178\u8FA3\u5F00\u80C3\uFF0C\u914D\u7C73\u996D\u521A\u597D\u3002",
    body: "\u6311\u4E3B\u8857\u5C3D\u5934\u4EBA\u591A\u7684\u8001\u5E97\u8FDB\uFF0C\u9E21\u6742\u9505\u73B0\u7092\u73B0\u4E0A\uFF0C\u4E24\u4EBA\u4E00\u9505\u5C31\u591F\u3002\u9505\u91CC\u7684\u6CE1\u6912\u548C\u841D\u535C\u662F\u5473\u9053\u7684\u5173\u952E\uFF0C\u522B\u53EA\u6311\u9E21\u6742\u5403\u3002\u5403\u5B8C\u5F80\u767D\u516C\u9986\u65B9\u5411\u6253\u8F66\uFF0C\u8DEF\u4E0A\u80FD\u6B47\u4E00\u4F1A\u513F\u3002",
    routes: [
      ["\u4E00\u9505\u9E21\u6742", "\u9178\u8FA3\u4E0B\u996D\uFF0C\u4E24\u4EBA\u4E00\u9505"],
      ["\u914D\u4E00\u789F\u65F6\u852C", "\u89E3\u8FA3\uFF0C\u522B\u53EA\u5403\u8364"],
      ["\u6253\u8F66\u53BB\u767D\u516C\u9986", "\u5403\u5B8C\u4E0A\u8F66\uFF0C\u5341\u5206\u949F"]
    ],
    comment: "\u9E21\u6742\u9505\u6BD4\u60F3\u8C61\u4E2D\u597D\u5403\uFF0C\u9178\u8FA3\u7279\u522B\u4E0B\u996D\uFF0C\u4E24\u4EBA\u4E00\u9505\u521A\u597D\u3002"
  },
  {
    id: "spot-baigongguan",
    spotIds: ["baigongguan"],
    title: "\u767D\u516C\u9986\uFF1A\u6B4C\u4E50\u5C71\u4E0B\u7684\u65E7\u5740",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86 \xB7 \u6B4C\u4E50\u5C71 \xB7 \u4EBA\u6587",
    city: "\u91CD\u5E86",
    caption: "\u4E0A\u5C71\u7684\u53F0\u9636\u4E0D\u5C11\uFF0C\u7A7F\u8212\u670D\u7684\u978B",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u9700\u9884\u7EA6 \xB7 \u9002\u5408\u4E0B\u5348",
    img: "/img/p_34719842.jpg",
    intro: "\u767D\u516C\u9986\u5728\u6B4C\u4E50\u5C71\u9E93\uFF0C\u7EA2\u5CA9\u65E7\u5740\uFF0C\u5C71\u8DEF\u6709\u53F0\u9636\uFF0C\u4E0B\u5348\u53BB\u5149\u7EBF\u6B63\u597D\u3002",
    body: "\u63D0\u524D\u5728\u516C\u4F17\u53F7\u9884\u7EA6\uFF0C\u5E26\u8EAB\u4EFD\u8BC1\u3002\u4ECE\u5C71\u811A\u6B65\u884C\u4E0A\u53BB\u6709\u4E00\u6BB5\u53F0\u9636\uFF0C\u6162\u6162\u8D70\u3002\u53C2\u89C2\u5B8C\u53EF\u4EE5\u5728\u5C71\u9876\u5E73\u53F0\u770B\u4E00\u773C\u6B4C\u4E50\u5C71\uFF0C\u518D\u5F80\u6E23\u6ED3\u6D1E\u65B9\u5411\u8D70\u3002\u508D\u665A\u4E0B\u5C71\u53BB\u6D2A\u5D16\u6D1E\uFF0C\u65F6\u95F4\u6B63\u597D\u3002",
    routes: [
      ["\u516C\u4F17\u53F7\u9884\u7EA6", "\u514D\u8D39\u4F46\u540D\u989D\u6709\u9650\uFF0C\u63D0\u524D\u7EA6"],
      ["\u65E7\u5740\u4E0E\u5C55\u9648", "\u5148\u770B\u5C55\u5BA4\uFF0C\u518D\u8D70\u9662\u5B50"],
      ["\u4E0B\u5C71\u53BB\u6D2A\u5D16\u6D1E", "\u508D\u665A\u5230\uFF0C\u6B63\u597D\u7B49\u4EAE\u706F"]
    ],
    comment: "\u53F0\u9636\u6BD4\u60F3\u8C61\u4E2D\u591A\uFF0C\u7A7F\u8212\u670D\u7684\u978B\u53BB\uFF0C\u4E0B\u5348\u5149\u7EBF\u4E5F\u597D\u3002"
  },
  {
    id: "spot-shancheng",
    spotIds: ["shancheng"],
    title: "\u5C71\u57CE\u6B65\u9053\uFF1A\u4E00\u8DEF\u722C\u5761\u7684\u8001\u57CE\u5899",
    author: "\u5C71\u57CE\u722C\u5761\u738B",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u6B65\u884C",
    city: "\u91CD\u5E86",
    caption: "\u4ECE\u9886\u4E8B\u5DF7\u5F80\u4E0B\u8D70\uFF0C\u6BD4\u5F80\u4E0A\u722C\u7701\u529B",
    routeNote: "\u7EA6 2 \u5C0F\u65F6 \xB7 \u6B65\u884C \xB7 \u5EFA\u8BAE\u4E0A\u5348",
    img: "/img/hefang-a.jpg",
    intro: "\u5C71\u57CE\u6B65\u9053\u6CBF\u8001\u57CE\u5899\u548C\u540A\u811A\u697C\u722C\u5761\uFF0C\u4E0A\u5348\u4ECE\u9886\u4E8B\u5DF7\u5F80\u91CC\u8D70\uFF0C\u4EBA\u5C11\u53C8\u51C9\u5FEB\u3002",
    body: "\u4ECE\u9886\u4E8B\u5DF7\u5165\u53E3\u8FDB\u53BB\uFF0C\u6CBF\u6B65\u9053\u4E00\u8DEF\u5F80\u4E0B\uFF0C\u80FD\u770B\u5230\u8001\u57CE\u5899\u548C\u6C5F\u5BF9\u5CB8\u7684\u9AD8\u697C\u3002\u4E2D\u9014\u6709\u6B47\u811A\u7684\u5E73\u53F0\uFF0C\u5E26\u74F6\u6C34\u3002\u8D70\u5230\u4E0B\u534A\u6BB5\u5C31\u63A5\u4E0A\u82B1\u5E02\u8C4C\u6742\u9762\uFF0C\u4E2D\u5348\u6B63\u597D\u5403\u9762\u3002",
    routes: [
      ["\u9886\u4E8B\u5DF7\u5165\u53E3", "\u4ECE\u8FD9\u91CC\u5F80\u4E0B\u8D70\uFF0C\u7701\u529B"],
      ["\u8001\u57CE\u5899\u4E0E\u540A\u811A\u697C", "\u4E2D\u9014\u5E73\u53F0\u6B47\u811A\uFF0C\u5E26\u6C34"],
      ["\u4E0B\u6BB5\u63A5\u82B1\u5E02\u8857", "\u4E2D\u5348\u5403\u8C4C\u6742\u9762"]
    ],
    comment: "\u4ECE\u9886\u4E8B\u5DF7\u5F80\u4E0B\u8D70\u7701\u529B\u5F88\u591A\uFF0C\u6CBF\u9014\u7684\u8001\u57CE\u5899\u4E5F\u597D\u770B\u3002"
  },
  {
    id: "spot-huashi",
    spotIds: ["huashi", "peijie->huashi"],
    title: "\u82B1\u5E02\u8C4C\u6742\u9762\uFF1A\u5E72\u6E9C\u8C4C\u6742\u52A0\u714E\u86CB",
    author: "\u4E00\u7897\u5C0F\u9762",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u7F8E\u98DF",
    city: "\u91CD\u5E86",
    caption: "\u65E9\u4E0A\u6700\u70ED\u95F9\uFF0C\u4E2D\u5348\u4E5F\u4E0D\u65AD\u5BA2",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u4EBA\u5747 20 \xB7 \u9519\u5CF0\u5403",
    img: "/img/hefang-food.jpg",
    intro: "\u82B1\u5E02\u8C4C\u6742\u9762\u662F\u91CD\u5E86\u5C0F\u9762\u7684\u8001\u5473\u9053\uFF0C\u5E72\u6E9C\u8C4C\u6742\u52A0\u4E2A\u714E\u86CB\u662F\u6807\u51C6\u70B9\u6CD5\u3002",
    body: "\u9762\u7AEF\u4E0A\u6765\u5148\u62CC\u5300\uFF0C\u8C4C\u8C46\u8F6F\u7CEF\u3001\u6742\u9171\u54B8\u9999\u3002\u80FD\u5403\u8FA3\u5C31\u52A0\u4E00\u52FA\u6CB9\u8FA3\u5B50\uFF0C\u914D\u4E00\u7897\u51B0\u7C89\u89E3\u8FA3\u3002\u5E97\u5C0F\u7FFB\u53F0\u5FEB\uFF0C\u7B49\u4F4D\u4E0D\u4F1A\u592A\u4E45\uFF0C\u5403\u5B8C\u63A5\u7740\u53BB\u6E56\u5E7F\u4F1A\u9986\u3002",
    routes: [
      ["\u5E72\u6E9C\u8C4C\u6742", "\u5148\u62CC\u5300\uFF0C\u8C4C\u8C46\u8F6F\u7CEF"],
      ["\u52A0\u714E\u86CB\u4E0E\u51B0\u7C89", "\u89E3\u8FA3\uFF0C\u6B63\u597D\u7684\u642D\u914D"],
      ["\u6B65\u884C\u53BB\u6E56\u5E7F\u4F1A\u9986", "\u5403\u5B8C\u5341\u6765\u5206\u949F"]
    ],
    comment: "\u5E72\u6E9C\u8C4C\u6742\u52A0\u714E\u86CB\u662F\u6807\u914D\uFF0C\u62CC\u5F00\u4E4B\u540E\u771F\u7684\u9999\u3002"
  },
  {
    id: "spot-huguang",
    spotIds: ["huguang"],
    title: "\u6E56\u5E7F\u4F1A\u9986\uFF1A\u9EC4\u5899\u9EDB\u74E6\u7684\u79FB\u6C11\u5EFA\u7B51",
    author: "\u770B\u5C55\u7684\u4EBA",
    meta: "\u91CD\u5E86 \xB7 \u6E1D\u4E2D \xB7 \u4EBA\u6587",
    city: "\u91CD\u5E86",
    caption: "\u9EC4\u5899\u90A3\u9762\u62CD\u4EBA\u50CF\uFF0C\u5149\u7EBF\u5F88\u67D4",
    routeNote: "\u7EA6 1.5 \u5C0F\u65F6 \xB7 \u4E0B\u5348\u5408\u9002 \xB7 \u6B65\u884C\u5E73\u7F13",
    img: "/img/lingyin-hall.jpg",
    intro: "\u6E56\u5E7F\u4F1A\u9986\u662F\u6E05\u4EE3\u79FB\u6C11\u4FEE\u7684\u4F1A\u9986\uFF0C\u9EC4\u5899\u9EDB\u74E6\u548C\u620F\u53F0\u662F\u6700\u597D\u770B\u7684\u90E8\u5206\u3002",
    body: "\u4E0B\u5348\u4E24\u70B9\u8FDB\uFF0C\u4EBA\u4E0D\u591A\u3002\u5148\u770B\u79B9\u738B\u5BAB\u620F\u53F0\uFF0C\u518D\u5F80\u4E34\u6C5F\u7684\u4E00\u9762\u8D70\uFF0C\u9EC4\u5899\u90A3\u4FA7\u62CD\u51FA\u6765\u5F88\u5E72\u51C0\u3002\u9986\u91CC\u8FD8\u6709\u79FB\u6C11\u5C55\uFF0C\u770B\u5B8C\u5F80\u957F\u6C5F\u7D22\u9053\u65B9\u5411\u8D70\uFF0C\u5341\u6765\u5206\u949F\u3002",
    routes: [
      ["\u79B9\u738B\u5BAB\u620F\u53F0", "\u8FDB\u95E8\u5148\u770B\uFF0C\u6728\u96D5\u7CBE\u7F8E"],
      ["\u9EC4\u5899\u4E0E\u4E34\u6C5F\u9762", "\u4E0B\u5348\u5149\u7EBF\u67D4\u548C"],
      ["\u6B65\u884C\u53BB\u957F\u6C5F\u7D22\u9053", "\u5341\u6765\u5206\u949F\uFF0C\u6B63\u597D\u63A5\u4E0A"]
    ],
    comment: "\u9EC4\u5899\u90A3\u9762\u62CD\u4EBA\u50CF\u5F88\u597D\u770B\uFF0C\u4E0B\u5348\u5149\u7EBF\u7279\u522B\u67D4\u3002"
  },
  {
    id: "spot-suodao",
    spotIds: ["suodao"],
    title: "\u957F\u6C5F\u7D22\u9053\uFF1A\u8DE8\u6C5F\u770B\u5C71\u57CE",
    author: "\u6865\u4E0A\u7684\u98CE",
    meta: "\u91CD\u5E86 \xB7 \u957F\u6C5F\u7D22\u9053 \xB7 \u4EA4\u901A",
    city: "\u91CD\u5E86",
    caption: "\u63D0\u524D\u4E70\u7968\uFF0C\u9760\u7A97\u7AD9",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u9700\u8D2D\u7968 \xB7 \u5EFA\u8BAE\u508D\u665A",
    img: "/img/chongqing.jpg",
    intro: "\u957F\u6C5F\u7D22\u9053\u4ECE\u6E1D\u4E2D\u8FC7\u6C5F\uFF0C\u77ED\u77ED\u51E0\u5206\u949F\u80FD\u770B\u5B8C\u6574\u4E2A\u5C71\u57CE\u7684\u7ACB\u4F53\u3002",
    body: "\u63D0\u524D\u5728\u5C0F\u7A0B\u5E8F\u4E70\u7968\uFF0C\u73B0\u573A\u6392\u961F\u8981\u7B49\u5F88\u4E45\u3002\u4E0A\u8F66\u9760\u7A97\u7AD9\uFF0C\u5F80\u6C5F\u9762\u90A3\u4E00\u4FA7\u770B\uFF0C\u56DE\u671B\u6E1D\u4E2D\u7684\u697C\u7FA4\u6700\u5B8C\u6574\u3002\u8FC7\u6C5F\u540E\u53EF\u4EE5\u5728\u5357\u6EE8\u8DEF\u8D70\u4E00\u6BB5\uFF0C\u7B49\u5929\u9ED1\u770B\u706F\u3002",
    routes: [
      ["\u63D0\u524D\u8D2D\u7968", "\u73B0\u573A\u6392\u961F\u4E45\uFF0C\u7EBF\u4E0A\u5148\u4E70"],
      ["\u9760\u7A97\u7AD9", "\u56DE\u671B\u6E1D\u4E2D\uFF0C\u6700\u5B8C\u6574"],
      ["\u8FC7\u6C5F\u5230\u5357\u6EE8\u8DEF", "\u6B63\u597D\u7B49\u665A\u971E"]
    ],
    comment: "\u9760\u7A97\u7AD9\u771F\u7684\u503C\uFF0C\u8FC7\u6C5F\u90A3\u51E0\u5206\u949F\u80FD\u628A\u5C71\u57CE\u770B\u4E2A\u5927\u6982\u3002"
  },
  {
    id: "spot-nanbin",
    spotIds: ["nanbin"],
    title: "\u5357\u6EE8\u8DEF\uFF1A\u6C5F\u5BF9\u5CB8\u770B\u6E1D\u4E2D\u706F\u706B",
    author: "\u591C\u6E38\u5C0F\u5468",
    meta: "\u91CD\u5E86 \xB7 \u5357\u6EE8\u8DEF \xB7 \u591C\u666F",
    city: "\u91CD\u5E86",
    caption: "\u4E03\u70B9\u534A\u4EE5\u540E\uFF0C\u6E1D\u4E2D\u7684\u706F\u5168\u4EAE",
    routeNote: "\u591C\u6E38 \xB7 \u7EA6 1.5 \u5C0F\u65F6 \xB7 19:30 \u540E",
    img: "/img/qiantang.jpg",
    intro: "\u5357\u6EE8\u8DEF\u5728\u6C5F\u5BF9\u5CB8\uFF0C\u770B\u6E1D\u4E2D\u7684\u706F\u6700\u5B8C\u6574\uFF0C\u6C5F\u98CE\u4E5F\u8212\u670D\u3002",
    body: "\u508D\u665A\u5148\u6CBF\u6C5F\u8FB9\u8D70\u5230\u89C2\u666F\u5E73\u53F0\uFF0C\u4E03\u70B9\u534A\u4EE5\u540E\u6E1D\u4E2D\u7684\u706F\u5168\u4EAE\uFF0C\u5BF9\u5CB8\u50CF\u4E00\u5757\u53D1\u5149\u7684\u5C4F\u3002\u4EBA\u591A\u7684\u65F6\u5019\u522B\u6324\u5728\u5E73\u53F0\u4E2D\u95F4\uFF0C\u5F80\u4E24\u4FA7\u8D70\u4E00\u6BB5\u53CD\u800C\u89C6\u91CE\u66F4\u597D\u3002\u591C\u91CC\u98CE\u5927\uFF0C\u5E26\u4EF6\u5916\u5957\u3002",
    routes: [
      ["\u6CBF\u6C5F\u6B65\u9053", "\u508D\u665A\u5148\u8D70\u4E00\u6BB5\uFF0C\u770B\u5929\u8272"],
      ["\u89C2\u666F\u5E73\u53F0", "\u4E03\u70B9\u534A\u706F\u5168\u4EAE"],
      ["\u5F80\u4E24\u4FA7\u8D70", "\u4EBA\u5C11\uFF0C\u89C6\u91CE\u66F4\u5F00"]
    ],
    comment: "\u4E03\u70B9\u534A\u706F\u5168\u4EAE\u4E4B\u540E\u771F\u7684\u5F88\u9707\u64BC\uFF0C\u6C5F\u98CE\u4E5F\u8212\u670D\u3002"
  },
  {
    id: "spot-wulong",
    spotIds: ["wulong"],
    title: "\u6B66\u9686\u5929\u751F\u4E09\u6865\uFF1A\u4E00\u5929\u8D70\u4E09\u5EA7\u6865",
    author: "\u5C71\u91CC\u8D70\u8D70",
    meta: "\u91CD\u5E86 \xB7 \u6B66\u9686 \xB7 \u81EA\u7136",
    city: "\u91CD\u5E86",
    caption: "\u5148\u5750\u89C2\u5149\u8F66\u5230\u5929\u9F99\u6865\uFF0C\u5F80\u4E0B\u8D70",
    routeNote: "\u7EA6 3 \u5C0F\u65F6 \xB7 \u6B65\u884C\u6709\u53F0\u9636 \xB7 \u7A7F\u8FD0\u52A8\u978B",
    img: "/img/xixi.jpg",
    intro: "\u5929\u751F\u4E09\u6865\u662F\u6B66\u9686\u7684\u4E3B\u89D2\uFF0C\u5929\u9F99\u6865\u3001\u9752\u9F99\u6865\u3001\u9ED1\u9F99\u6865\u8FDE\u7740\u8D70\uFF0C\u5168\u7A0B\u6709\u53F0\u9636\u3002",
    body: "\u8FDB\u666F\u533A\u5148\u5750\u89C2\u5149\u8F66\u5230\u6700\u91CC\u9762\u7684\u5165\u53E3\uFF0C\u4E00\u8DEF\u5F80\u4E0B\u8D70\uFF0C\u7701\u529B\u3002\u4E09\u5EA7\u6865\u5404\u6709\u89C2\u666F\u5E73\u53F0\uFF0C\u9752\u9F99\u6865\u90A3\u6BB5\u5CE1\u8C37\u6700\u7A84\u3002\u51FA\u666F\u533A\u6709\u89C2\u5149\u7535\u68AF\uFF0C\u522B\u786C\u722C\u53F0\u9636\u3002\u4E2D\u5348\u5728\u9547\u4E0A\u5403\u519C\u5BB6\u83DC\u3002",
    routes: [
      ["\u89C2\u5149\u8F66\u5230\u6700\u91CC\u9762", "\u4ECE\u4E0B\u5F80\u4E0A\u8D70\uFF0C\u7701\u529B"],
      ["\u4E09\u6865\u89C2\u666F\u5E73\u53F0", "\u9752\u9F99\u6865\u5CE1\u8C37\u6700\u7A84"],
      ["\u51FA\u666F\u533A\u5750\u7535\u68AF", "\u522B\u786C\u722C\u53F0\u9636"]
    ],
    comment: "\u5148\u5750\u8F66\u5230\u6700\u91CC\u9762\u5F80\u4E0B\u8D70\u7701\u529B\u5F88\u591A\uFF0C\u4E09\u5EA7\u6865\u90FD\u503C\u5F97\u6162\u6162\u770B\u3002"
  },
  {
    id: "spot-wulong-lunch",
    spotIds: ["wulong-lunch"],
    title: "\u6B66\u9686\u519C\u5BB6\u83DC\uFF1A\u5C71\u91CC\u7684\u7F8A\u8089\u6C64\u9505",
    author: "\u5C71\u91CC\u8D70\u8D70",
    meta: "\u91CD\u5E86 \xB7 \u6B66\u9686 \xB7 \u7F8E\u98DF",
    city: "\u91CD\u5E86",
    caption: "\u4E00\u7897\u7F8A\u8089\u6C64\uFF0C\u628A\u5C71\u91CC\u7684\u5BD2\u6C14\u8D76\u8D70",
    routeNote: "\u7EA6 1 \u5C0F\u65F6 \xB7 \u5348\u9910 \xB7 \u9547\u4E0A\u8001\u5E97",
    img: "/img/hefang-food.jpg",
    intro: "\u6B66\u9686\u9547\u4E0A\u7684\u519C\u5BB6\u83DC\u4EE5\u7F8A\u8089\u6C64\u9505\u548C\u5C71\u7B0B\u4E3A\u4E3B\uFF0C\u8D70\u5B8C\u4E09\u6865\u6B63\u597D\u8865\u4E00\u8865\u3002",
    body: "\u6311\u9547\u4E0A\u4EBA\u591A\u7684\u519C\u5BB6\u5E97\uFF0C\u7F8A\u8089\u6C64\u9505\u6309\u4EBA\u6570\u70B9\uFF0C\u914D\u4E00\u76D8\u7092\u5C71\u7B0B\u3002\u6C64\u662F\u5976\u767D\u8272\u7684\uFF0C\u5148\u559D\u4E00\u7897\u518D\u5403\u8089\u3002\u5403\u5B8C\u5750\u666F\u533A\u7684\u8F66\u53BB\u4ED9\u5973\u5C71\uFF0C\u8DEF\u4E0A\u534A\u5C0F\u65F6\u3002",
    routes: [
      ["\u7F8A\u8089\u6C64\u9505", "\u5148\u559D\u6C64\uFF0C\u518D\u5403\u8089"],
      ["\u7092\u5C71\u7B0B\u4E0E\u814A\u8089", "\u5C71\u91CC\u5BB6\u5E38\u5473"],
      ["\u53BB\u4ED9\u5973\u5C71\u7684\u8F66", "\u534A\u5C0F\u65F6\u8F66\u7A0B"]
    ],
    comment: "\u8D70\u5B8C\u4E09\u6865\u559D\u4E00\u7897\u7F8A\u8089\u6C64\uFF0C\u6574\u4E2A\u4EBA\u90FD\u6696\u8FC7\u6765\u4E86\u3002"
  },
  {
    id: "spot-xiannvshan",
    spotIds: ["xiannvshan"],
    title: "\u4ED9\u5973\u5C71\u8349\u539F\uFF1A\u5750\u5C0F\u706B\u8F66\u6162\u6162\u901B",
    author: "\u5C71\u91CC\u8D70\u8D70",
    meta: "\u91CD\u5E86 \xB7 \u6B66\u9686 \xB7 \u8349\u539F",
    city: "\u91CD\u5E86",
    caption: "\u5C0F\u706B\u8F66\u5230\u8349\u539F\u6DF1\u5904\uFF0C\u98CE\u5927\u5E26\u5916\u5957",
    routeNote: "\u7EA6 2.5 \u5C0F\u65F6 \xB7 \u4E0B\u5348\u5408\u9002 \xB7 \u5E26\u5916\u5957",
    img: "/img/xixi-wide.jpg",
    intro: "\u4ED9\u5973\u5C71\u662F\u4E00\u7247\u9AD8\u5C71\u8349\u539F\uFF0C\u5750\u5C0F\u706B\u8F66\u5230\u6DF1\u5904\uFF0C\u8D70\u4E00\u6BB5\u6728\u6808\u9053\u5C31\u591F\u3002",
    body: "\u4E0B\u5348\u4E09\u70B9\u524D\u540E\u4E0A\u5C71\uFF0C\u8349\u539F\u4E0A\u98CE\u5927\uFF0C\u5E26\u4EF6\u5916\u5957\u3002\u5C0F\u706B\u8F66\u5230\u8349\u539F\u6DF1\u5904\uFF0C\u4E0B\u8F66\u6CBF\u6728\u6808\u9053\u8D70\uFF0C\u522B\u8D70\u592A\u8FDC\u3002\u508D\u665A\u56DE\u57CE\uFF0C\u6B63\u597D\u8D76\u4E0A\u6B66\u9686\u7684\u665A\u971E\u3002",
    routes: [
      ["\u5C0F\u706B\u8F66\u5230\u8349\u539F\u6DF1\u5904", "\u5750\u53F3\u624B\u8FB9\uFF0C\u770B\u8349\u539F"],
      ["\u6728\u6808\u9053\u6563\u6B65", "\u8D70\u4E00\u6BB5\u5C31\u56DE\uFF0C\u98CE\u5927"],
      ["\u508D\u665A\u56DE\u57CE", "\u8DEF\u4E0A\u80FD\u770B\u665A\u971E"]
    ],
    comment: "\u8349\u539F\u4E0A\u98CE\u5F88\u5927\uFF0C\u590F\u5929\u53BB\u4E5F\u8981\u5E26\u5916\u5957\uFF0C\u5C0F\u706B\u8F66\u503C\u5F97\u5750\u3002"
  }
];
var SPOT_GUIDE_PATH = {
  // 蓝眼泪夜景与成都夜游攻略本来就是同一条路线
  "blue-tears": "/guides/dujiangyan-night",
  // 住宿行不是景点，落到住宿偏好页而不是首页
  hotel: "/plan?focus=hotel",
  ...Object.fromEntries(DEFS.flatMap((d) => d.spotIds.map((s) => [s, `/guides/${d.id}`])))
};
var SPOT_GUIDE_CARDS = DEFS.map((d) => ({
  id: d.id,
  title: d.title,
  author: d.author,
  meta: d.meta,
  city: d.city,
  caption: d.caption,
  routeNote: d.routeNote,
  img: d.img,
  likes: 320 + d.id.length * 13,
  comments: 2,
  intro: d.intro,
  body: d.body,
  routes: d.routes.map(([title, desc], i) => ({ tag: `0${i + 1}`, title, desc }))
}));
var SPOT_GUIDE_COMMENTS = Object.fromEntries(
  DEFS.map((d) => [
    d.id,
    [
      { id: `${d.id}-c1`, avatar: d.author.slice(0, 1), name: d.author, meta: `\u521A\u521A \xB7 ${d.city}`, text: d.comment },
      { id: `${d.id}-c2`, avatar: "\u65C5", name: "\u65C5\u9014\u7B14\u8BB0", meta: "2 \u5929\u524D \xB7 \u6536\u85CF\u4E86\u8DEF\u7EBF", text: `\u7167\u7740\u300C${d.title}\u300D\u8D70\u4E86\u4E00\u904D\uFF0C\u8282\u594F\u521A\u597D\uFF0C\u4E0D\u7528\u6298\u8FD4\u3002` }
    ]
  ])
);
var SPOT_GUIDE_IDS = SPOT_GUIDE_CARDS.map((g) => g.id);
var SPOT_GUIDE_IMGS = [.../* @__PURE__ */ new Set([...SPOT_GUIDE_CARDS.map((g) => g.img), IMG.hotel])];

// ../web/src/data/spots.ts
var SPOT_PAGES = {
  xihu: {
    id: "xihu",
    name: "\u897F\u6E56",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.westLakeWide,
    heading: "\u897F\u6E56\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 128 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "xihu-morning",
        title: "\u6E05\u6668\u65AD\u6865\u5230\u767D\u5824\uFF1A2 \u5C0F\u65F6\u6162\u8D70\u8DEF\u7EBF",
        meta: "\u6797\u5C0F\u6EE1 \xB7 \u6536\u85CF 1.2k \xB7 2 \u5C0F\u65F6",
        img: IMG.westLake,
        stops: [
          { name: "\u65AD\u6865\u6B8B\u96EA", mins: 45, desc: "\u4ECE\u5317\u5C71\u8857\u8FDB\u6765\uFF0C\u6865\u4E0A\u6B63\u5BF9\u767D\u5824", img: IMG.westLake },
          { name: "\u767D\u5824 \xB7 \u5E73\u6E56\u79CB\u6708", mins: 45, desc: "\u6CBF\u6E56\u8D70\uFF0C\u79CB\u5929\u4E00\u8DEF\u6842\u82B1\u9999", img: IMG.westLakeWide },
          { name: "\u5B64\u5C71 \xB7 \u897F\u6CE0\u6865", mins: 30, desc: "\u4EBA\u5C11\uFF0C\u80FD\u5750\u4E0B\u770B\u6E56\u9762", img: IMG.xihuFamily }
        ]
      },
      {
        guideId: "xihu-family",
        title: "\u5E26\u7238\u5988\u901B\u897F\u6E56\uFF0C\u5C11\u8D70\u8DEF\u7684\u8D70\u6CD5",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 860 \xB7 \u534A\u65E5",
        img: IMG.xihuFamily,
        // 站点跟这篇正文里的路线速览对齐：断桥到白堤接驳、楼外楼吃饭、灵隐寺少走路
        covers: ["louwailou", "lingyin"],
        stops: [
          { name: "\u65AD\u6865\u6B8B\u96EA \u2192 \u767D\u5824\uFF08\u63A5\u9A73\uFF09", mins: 50, desc: "\u5C11\u8D70\u7EA6 1.7 \u516C\u91CC\uFF0C\u5750\u4E00\u6BB5\u666F\u533A\u7535\u74F6\u8F66", img: IMG.westLake },
          { name: "\u697C\u5916\u697C \xB7 \u5348\u9910", mins: 70, desc: "\u9760\u7A97\u4F4D\u7F6E\u53EF\u4EE5\u770B\u6E56\uFF0C11 \u70B9\u524D\u5230\u80FD\u5750\u4E0A", img: IMG.louwailou },
          { name: "\u7075\u9690\u5BFA \xB7 \u53EA\u8D70\u4E09\u8FDB\u6BBF", mins: 90, desc: "\u53F0\u9636\u591A\uFF0C\u8D70\u5B8C\u5927\u96C4\u5B9D\u6BBF\u5C31\u6298\u8FD4", img: IMG.lingyin }
        ]
      },
      {
        guideId: "xihu-food",
        title: "\u897F\u6E56\u8FB9 5 \u5BB6\u4E0D\u8E29\u96F7\u7684\u676D\u5E2E\u83DC",
        meta: "\u9648\u4E00\u7897 \xB7 \u6536\u85CF 2.3k \xB7 \u7F8E\u98DF",
        img: IMG.louwailou,
        // 店铺合集，不是一条当天走法，所以不给「按这条重排」
        planable: false,
        stops: [
          { name: "\u697C\u5916\u697C \xB7 \u5B64\u5C71\u8DEF", mins: 70, desc: "\u897F\u6E56\u918B\u9C7C\u3001\u9F99\u4E95\u867E\u4EC1\uFF0C\u9760\u7A97\u53EF\u770B\u6E56", img: IMG.louwailou },
          { name: "\u77E5\u5473\u89C2 \xB7 \u4EC1\u548C\u8DEF", mins: 30, desc: "\u5C0F\u7B3C\u4E0E\u732B\u8033\u6735\uFF0C\u7FFB\u53F0\u5FEB", img: IMG.hefangFood },
          { name: "\u5F04\u5802\u91CC \xB7 \u5357\u5C71\u8DEF", mins: 50, desc: "\u4EBA\u5747 80 \u5DE6\u53F3\uFF0C\u9002\u5408\u5E26\u957F\u8F88", img: IMG.hefang }
        ]
      }
    ]
  },
  lingyin: {
    id: "lingyin",
    name: "\u7075\u9690\u5BFA",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.lingyinWide,
    heading: "\u7075\u9690\u5BFA\u600E\u4E48\u8D70\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 96 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "lingyin-morning",
        title: "\u7075\u9690\u5BFA + \u98DE\u6765\u5CF0\uFF1A2 \u5C0F\u65F6\u987A\u65F6\u9488\u8D70\u6CD5",
        meta: "\u5BFA\u524D\u5C0F\u5468 \xB7 \u6536\u85CF 960 \xB7 2 \u5C0F\u65F6",
        img: IMG.lingyin,
        stops: [
          { name: "\u98DE\u6765\u5CF0\u9020\u50CF", mins: 50, desc: "\u8FDB\u95E8\u5148\u770B\u77F3\u523B\uFF0C\u4EBA\u8FD8\u4E0D\u591A", img: IMG.lingyin },
          { name: "\u7075\u9690\u5BFA\u5927\u96C4\u5B9D\u6BBF", mins: 60, desc: "\u987A\u65F6\u9488\u4E00\u8DEF\u62DC\u4E0A\u53BB", img: IMG.lingyinHall },
          { name: "\u6C38\u798F\u5BFA", mins: 40, desc: "\u5F80\u4E0A\u8D70\u5341\u5206\u949F\uFF0C\u5F88\u5B89\u9759", img: IMG.lingyinWide }
        ]
      },
      {
        guideId: "lingyin-family",
        title: "\u5E26\u7238\u5988\u4E0A\u7075\u9690\uFF1A\u5C11\u722C\u53F0\u9636\u7684\u8DEF\u7EBF",
        meta: "\u963F\u5C9A \xB7 \u6536\u85CF 860 \xB7 \u534A\u65E5",
        img: IMG.lingyinHall,
        // 站点跟正文的「山门 → 大雄宝殿 → 电瓶车下山」对齐
        stops: [
          { name: "\u5C71\u95E8 \xB7 \u5929\u738B\u6BBF", mins: 40, desc: "\u5E73\u8DEF\uFF0C\u63A8\u8F66\u4E5F\u80FD\u8D70", img: IMG.lingyinWide },
          { name: "\u5927\u96C4\u5B9D\u6BBF \xB7 \u51B7\u6CC9\u4EAD", mins: 50, desc: "\u4E2D\u95F4\u5750\u4E0B\u6B47 10 \u5206\u949F", img: IMG.lingyinHall },
          { name: "\u666F\u533A\u7535\u74F6\u8F66\u4E0B\u5C71", mins: 25, desc: "\u7EA6 5 \u5206\u949F\u4E00\u73ED\uFF0C\u7701\u6389\u4E0A\u5761", img: IMG.lingyinFood }
        ]
      },
      {
        guideId: "lingyin-food",
        title: "\u7075\u9690\u5BFA\u5468\u8FB9 4 \u5BB6\u7D20\u658B\u4E0E\u8336\u70B9",
        meta: "\u8336\u70B9\u963F\u59E8 \xB7 \u6536\u85CF 640 \xB7 \u7D20\u658B",
        // 同样是店铺合集，不能替掉某一天的走法
        planable: false,
        img: IMG.lingyinFood,
        stops: [
          { name: "\u7075\u9690\u5BFA\u658B\u5802", mins: 40, desc: "\u7D20\u9762 15 \u5143\uFF0C11:00 \u5F00\u996D", img: IMG.lingyinFood },
          { name: "\u6CD5\u559C\u5BFA \xB7 \u7D20\u997C", mins: 40, desc: "\u73B0\u70E4\u7684\u7D20\u6708\u997C\uFF0C\u4E0B\u5348\u4E09\u70B9\u51FA\u7089", img: IMG.lingyinHall },
          { name: "\u5929\u7AFA\u8DEF\u8336\u5BA4", mins: 30, desc: "\u4E00\u58F6\u9F99\u4E95\u914D\u7D20\u70B9\u5FC3\uFF0C\u4EBA\u5747 60", img: IMG.lingyin }
        ]
      }
    ]
  },
  hefang: {
    id: "hefang",
    name: "\u6CB3\u574A\u8857",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.hefang,
    heading: "\u6CB3\u574A\u8857\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 74 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "hefang-night",
        title: "\u6CB3\u574A\u8857 + \u5357\u5B8B\u5FA1\u8857\uFF1A1.5 \u5C0F\u65F6\u901B\u5403\u8DEF\u7EBF",
        meta: "\u706F\u5F71 \xB7 \u6536\u85CF 780 \xB7 \u591C\u6E38",
        img: IMG.hefangA,
        // 顺序跟正文一致：吴山广场进，鼓楼出，不用原路返回
        stops: [
          { name: "\u5434\u5C71\u5E7F\u573A \u2192 \u6CB3\u574A\u8857", mins: 50, desc: "\u706F\u7B3C\u4EAE\u8D77\u6765\u4E4B\u540E\u6700\u597D\u770B", img: IMG.hefangA },
          { name: "\u5357\u5B8B\u5FA1\u8857", mins: 30, desc: "\u4EBA\u5C11\u4E00\u534A\uFF0C\u77F3\u677F\u8DEF\u597D\u8D70", img: IMG.hefang },
          { name: "\u9F13\u697C \xB7 \u6536\u5C3E", mins: 25, desc: "\u4ECE\u9F13\u697C\u51FA\uFF0C\u6253\u8F66\u6BD4\u539F\u8DEF\u8FD4\u56DE\u5FEB", img: IMG.hefangB }
        ]
      },
      {
        guideId: "hefang-food",
        title: "\u6CB3\u574A\u8857\u4E0D\u8E29\u96F7\u7684 5 \u5BB6\u5C0F\u5403",
        meta: "\u5B9A\u80DC\u7CD5 \xB7 \u6536\u85CF 1.5k \xB7 \u7F8E\u98DF",
        img: IMG.hefangFood,
        // 顺序与正文一致：先巷口定胜糕，再葱包桧，最后带龙须糖回家
        stops: [
          { name: "\u5B9A\u80DC\u7CD5 \xB7 \u5DF7\u53E3\u8001\u644A", mins: 20, desc: "6 \u5143\u4E00\u4EFD\uFF0C\u4E3B\u8857\u5356 12", img: IMG.hefangB },
          { name: "\u8471\u5305\u6867", mins: 20, desc: "\u73B0\u538B\u73B0\u70E4\uFF0C\u8D81\u70ED\u5403", img: IMG.hefangFood },
          { name: "\u9F99\u987B\u7CD6 \xB7 \u624B\u4F5C", mins: 25, desc: "\u53EF\u4EE5\u770B\u7740\u62C9\uFF0C\u9002\u5408\u5E26\u56DE\u5BB6", img: IMG.hefang }
        ]
      },
      {
        guideId: "hefang-craft",
        title: "\u5E26\u5A03\u901B\u6CB3\u574A\u8857\uFF1A\u624B\u4F5C\u3001\u7CD6\u753B\u4E0E\u76AE\u5F71",
        meta: "\u7CD6\u753B\u5E08\u5085 \xB7 \u6536\u85CF 520 \xB7 \u4EB2\u5B50",
        img: IMG.hefangCraft,
        stops: [
          { name: "\u7CD6\u753B\u644A", mins: 25, desc: "\u8BA9\u5B69\u5B50\u81EA\u5DF1\u8F6C\u76D8\u9009\u56FE\u6848", img: IMG.hefangCraft },
          { name: "\u76AE\u5F71\u9986", mins: 20, desc: "\u6574\u70B9\u4E00\u573A\uFF0C\u5341\u4E94\u5206\u949F", img: IMG.hefangA },
          { name: "\u624B\u4F5C\u706F\u7B3C", mins: 40, desc: "\u8981\u63D0\u524D\u4E00\u5929\u9884\u7EA6", img: IMG.hefang }
        ]
      }
    ]
  },
  xixi: {
    id: "xixi",
    name: "\u897F\u6EAA\u6E7F\u5730",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.xixiWide,
    heading: "\u897F\u6EAA\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 63 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "xixi-boat",
        title: "\u897F\u6EAA\u6E7F\u5730\u6447\u6A79\u8239\uFF1A\u534A\u65E5\u6162\u6E38\u8DEF\u7EBF",
        meta: "\u6447\u6A79\u5E08\u5085 \xB7 \u6536\u85CF 880 \xB7 \u534A\u65E5",
        img: IMG.xixi,
        // 站点 = 正文的三段：上船、深潭口上岸、换电瓶船回来
        stops: [
          { name: "\u5468\u5BB6\u6751\u7801\u5934 \u2192 \u82A6\u82C7\u8361", mins: 55, desc: "\u8239\u884C\u7EA6 40 \u5206\u949F\uFF0C\u4E2D\u9014\u4E0D\u505C\u8239", img: IMG.xixi },
          { name: "\u6DF1\u6F6D\u53E3 \xB7 \u4E0A\u5CB8", mins: 45, desc: "\u8001\u8857\u4E0E\u67FF\u5B50\u6811\uFF0C\u8D70 20 \u5206\u949F", img: IMG.jiuxi },
          { name: "\u56DE\u7A0B\u6362\u7535\u74F6\u8239", mins: 25, desc: "\u7EA6 15 \u5206\u949F\u56DE\u5230\u5468\u5BB6\u6751", img: IMG.xixiWide }
        ]
      },
      {
        guideId: "xixi-longjing",
        title: "\u897F\u6EAA + \u9F99\u4E95\u6751\uFF1A\u4E00\u5929\u91CC\u559D\u4E24\u6B21\u8336",
        meta: "\u8336\u5C71\u5BA2 \xB7 \u6536\u85CF 720 \xB7 1 \u5929",
        img: IMG.longjing,
        covers: ["longjing", "jiuxi"],
        stops: [
          { name: "\u897F\u6EAA\u6E7F\u5730", mins: 150, desc: "\u4E0A\u5348\u8239\u6E38\uFF0C\u4E0D\u4E0A\u5C71", img: IMG.xixi },
          { name: "\u9F99\u4E95\u6751\u8336\u519C\u5BB6", mins: 60, desc: "\u5750\u4E0B\u559D\u4E00\u676F\u660E\u524D", img: IMG.longjing },
          { name: "\u4E5D\u6EAA\u70DF\u6811", mins: 40, desc: "\u559D\u5B8C\u8336\u6CBF\u6EAA\u5F80\u4E0B\u8D70", img: IMG.jiuxi }
        ]
      },
      {
        guideId: "xixi-family",
        title: "\u5E26\u5A03\u901B\u897F\u6EAA\uFF1A\u63A8\u8F66\u80FD\u8D70\u7684\u8DEF\u7EBF",
        meta: "\u8C46\u8C46\u5988 \xB7 \u6536\u85CF 460 \xB7 \u4EB2\u5B50",
        img: IMG.xixi,
        stops: [
          { name: "\u5355\u7A0B\u6447\u6A79\u8239", mins: 45, desc: "\u516D\u4EBA\u4E00\u8239\uFF0C\u5B69\u5B50\u8981\u7A7F\u6551\u751F\u8863", img: IMG.xixiWide },
          { name: "\u6DF1\u6F6D\u53E3 \xB7 \u8001\u8857", mins: 55, desc: "\u6709\u67FF\u5B50\u548C\u7C73\u7CD5\uFF0C\u53EF\u4F11\u606F 30 \u5206\u949F", img: IMG.jiuxi },
          { name: "\u6808\u9053\u56DE\u7A0B", mins: 40, desc: "\u63A8\u8F66\u53EF\u884C\uFF0C\u7EA6 1.2 \u516C\u91CC", img: IMG.xixi }
        ]
      }
    ]
  },
  songcheng: {
    id: "songcheng",
    name: "\u5B8B\u57CE",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.songchengWide,
    heading: "\u5B8B\u57CE\u600E\u4E48\u73A9\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 88 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "songcheng-show",
        title: "\u5B8B\u57CE\u5343\u53E4\u60C5\uFF1A\u4E00\u573A\u6F14\u51FA\u7684\u597D\u4F4D\u7F6E",
        meta: "\u770B\u620F\u7684 \xB7 \u6536\u85CF 1.1k \xB7 3 \u5C0F\u65F6",
        img: IMG.songcheng,
        // 与正文一致：先逛园区，再看 14:00 场，最后从虹桥出园
        stops: [
          { name: "\u56ED\u533A \xB7 \u5E02\u4E95\u8857", mins: 50, desc: "\u5165\u573A\u540E\u5148\u901B\uFF0C\u7EA6 50 \u5206\u949F", img: IMG.songcheng },
          { name: "\u5343\u53E4\u60C5 \xB7 14:00 \u573A", mins: 90, desc: "\u63D0\u524D 30 \u5206\u949F\u8FDB\u573A\u9009\u5EA7", img: IMG.songchengWide },
          { name: "\u8679\u6865 \xB7 \u6536\u5C3E", mins: 20, desc: "\u6F14\u51FA\u540E\u4ECE\u8679\u6865\u51FA\u56ED\uFF0C\u4EBA\u5C11", img: IMG.songcheng }
        ]
      },
      {
        guideId: "songcheng-night",
        title: "\u5B8B\u57CE + \u94B1\u5858\u6C5F\u591C\u6E38\uFF1A\u628A\u591C\u665A\u7528\u6EE1",
        meta: "\u6C5F\u8FB9\u6563\u6B65 \xB7 \u6536\u85CF 940 \xB7 \u591C\u6E38",
        img: IMG.qiantang,
        covers: ["qiantang"],
        stops: [
          { name: "\u5B8B\u57CE \u2192 \u4E4B\u6C5F\u8DEF", mins: 40, desc: "\u6253\u8F66\u7EA6 15 \u5206\u949F\uFF0C\u907F\u5F00\u665A\u9AD8\u5CF0", img: IMG.songcheng },
          { name: "\u6C5F\u8FB9\u665A\u996D", mins: 60, desc: "\u7801\u5934\u9644\u8FD1\u6709\u51E0\u5BB6\u6C5F\u9C9C\u9986", img: IMG.songchengWide },
          { name: "19:00 \u591C\u6E38\u8239", mins: 90, desc: "\u5168\u7A0B 1.5 \u5C0F\u65F6\uFF0C\u770B\u4E24\u5CB8\u706F\u5149", img: IMG.qiantang }
        ]
      },
      {
        guideId: "songcheng-family",
        title: "\u5E26\u5C0F\u670B\u53CB\u901B\u5B8B\u57CE\uFF1A\u4E09\u5904\u5FC5\u73A9",
        meta: "\u679C\u679C\u7238 \xB7 \u6536\u85CF 380 \xB7 \u4EB2\u5B50",
        img: IMG.songcheng,
        stops: [
          { name: "\u5E02\u4E95\u8857 \xB7 \u629B\u7EE3\u7403", mins: 45, desc: "\u6574\u70B9\u4E00\u573A\uFF0C10 \u5206\u949F", img: IMG.songcheng },
          { name: "\u8679\u6865 \xB7 \u6C34\u4E0A\u8868\u6F14", mins: 40, desc: "\u6865\u8FB9\u7AD9\u7740\u770B\uFF0C\u6CE8\u610F\u522B\u6324", img: IMG.songchengWide },
          { name: "\u5343\u53E4\u60C5 \xB7 \u540E\u6392", mins: 70, desc: "\u6015\u5435\u5750\u540E\u6392\uFF0C\u97F3\u91CF\u5C0F\u4E00\u4E9B", img: IMG.songcheng }
        ]
      }
    ]
  },
  gongchen: {
    id: "gongchen",
    name: "\u62F1\u5BB8\u6865 \xB7 \u6865\u897F\u8857\u533A",
    cityId: "hangzhou",
    cityName: "\u676D\u5DDE",
    hero: IMG.canalWide,
    heading: "\u8FD0\u6CB3\u600E\u4E48\u901B\uFF1F3 \u6761\u8DEF\u7EBF\u53C2\u8003",
    sub: "\u6765\u81EA 58 \u4F4D\u65C5\u884C\u8005\u7684\u771F\u5B9E\u8BB0\u5F55",
    routes: [
      {
        guideId: "canal-oldstreet",
        title: "\u62F1\u5BB8\u6865\u4E0E\u6865\u897F\uFF1A1.5 \u5C0F\u65F6\u8001\u5F04\u5802\u8D70\u6CD5",
        meta: "\u6865\u897F\u8001\u90BB \xB7 \u6536\u85CF 720 \xB7 1.5 \u5C0F\u65F6",
        img: IMG.gongchen,
        stops: [
          { name: "\u62F1\u5BB8\u6865", mins: 30, desc: "\u4E0A\u6865\u770B\u8FD0\u6CB3\u6700\u5357\u7AEF", img: IMG.gongchen },
          { name: "\u6865\u897F\u5386\u53F2\u8857\u533A", mins: 45, desc: "\u91CC\u5F04\u8FD8\u7559\u7740\u6E05\u672B\u683C\u5C40", img: IMG.canalWide },
          { name: "\u8FD0\u6CB3\u8FB9\u8336\u9986", mins: 30, desc: "\u5750\u4E0B\u770B\u8239\u6765\u8239\u5F80", img: IMG.canalBoat }
        ]
      },
      {
        guideId: "canal-boat-ride",
        title: "\u62F1\u5BB8\u6865\u5750\u6F15\u822B\u5230\u9999\u79EF\u5BFA\uFF1A\u6C34\u4E0A 40 \u5206\u949F",
        meta: "\u8239\u8001\u5927 \xB7 \u6536\u85CF 640 \xB7 \u534A\u65E5",
        img: IMG.canalBoat,
        // 上岸就是大兜路街区，后面的运河漕舫/大兜路站点要让位
        covers: ["canal-boat", "dadu"],
        stops: [
          { name: "\u62F1\u5BB8\u6865\u7801\u5934", mins: 15, desc: "\u6865\u897F\u4FA7\u4E0B\u53F0\u9636\uFF0C\u63D0\u524D 10 \u5206\u949F\u5230", img: IMG.gongchen },
          { name: "\u7A7F\u6865\u6D1E \xB7 \u5317\u4E0A", mins: 40, desc: "\u8239\u884C\u7EA6 40 \u5206\u949F\uFF0C\u9760\u7A97\u5750", img: IMG.canalBoat },
          { name: "\u9999\u79EF\u5BFA \xB7 \u4E0A\u5CB8", mins: 40, desc: "\u4E0A\u5CB8\u5C31\u662F\u5927\u515C\u8DEF\u8857\u533A", img: IMG.dadu }
        ]
      },
      {
        guideId: "canal-dadu",
        title: "\u5927\u515C\u8DEF\u7D20\u98DF\u5730\u56FE\uFF1A\u8FD0\u6CB3\u8FB9\u5403\u4E00\u987F\u6162\u665A\u996D",
        meta: "\u7D20\u658B\u5BA2 \xB7 \u6536\u85CF 480 \xB7 \u665A\u9910",
        img: IMG.dadu,
        covers: ["canal-boat", "dadu"],
        stops: [
          { name: "\u9999\u79EF\u5BFA \xB7 \u95E8\u53E3", mins: 20, desc: "\u5BFA\u9662 17:00 \u5173\u95E8\uFF0C\u5148\u770B\u4E00\u773C", img: IMG.dadu },
          { name: "\u5927\u515C\u8DEF \xB7 \u7D20\u98DF\u9986", mins: 70, desc: "\u4EBA\u5747 60\uFF0C\u7D20\u70E7\u9E45\u503C\u5F97\u70B9", img: IMG.canalWide },
          { name: "\u6CBF\u6CB3\u8D70\u56DE\u6865\u4E0A", mins: 25, desc: "\u996D\u540E\u8D70\u56DE\u62F1\u5BB8\u6865\uFF0C\u770B\u4E24\u5CB8\u706F\u5F71", img: IMG.canalBoat }
        ]
      }
    ]
  },
  // 成都的都江堰 / 宽窄巷子攻略页，与杭州页共用同一套渲染与重排逻辑
  ...CHENGDU_SPOT_PAGES,
  // 苏州的拙政园 / 留园、重庆的洪崖洞 / 千厮门大桥
  ...SUZHOU_SPOT_PAGES,
  ...CHONGQING_SPOT_PAGES
};
function getSpotRoute(spotId, guideId) {
  return SPOT_PAGES[spotId]?.routes.find((r) => r.guideId === guideId);
}
function baseSpotId(id) {
  const i = id.indexOf("~");
  return i === -1 ? id : id.slice(0, i);
}
var SPOT_FALLBACK = {
  louwailou: "/guides/xihu-food",
  "louwailou->hefang-food": "/spot/hefang/guides",
  "louwailou->zhiweiguan": "/guides/xihu-food",
  longjing: "/spot/xixi/guides",
  jiuxi: "/spot/xixi/guides",
  qiantang: "/spot/songcheng/guides",
  "canal-boat": "/spot/gongchen/guides",
  dadu: "/spot/gongchen/guides",
  ...SPOT_GUIDE_PATH
};
function spotGuidePath(spotId, guideId) {
  if (guideId && routeOfGuide(guideId)) return `/guides/${guideId}`;
  const id = baseSpotId(spotId);
  if (SPOT_PAGES[id]) return `/spot/${id}/guides`;
  return SPOT_FALLBACK[id] ?? SPOT_FALLBACK[spotId] ?? "/guides";
}
function routeOfGuide(guideId) {
  for (const page of Object.values(SPOT_PAGES)) {
    const route = page.routes.find((r) => r.guideId === guideId);
    if (route) return { spotId: page.id, route };
  }
  return null;
}

// ../web/src/utils/planDates.ts
var DEFAULT_PLAN_DATES = { start: "2026-12-05", end: "2026-12-07" };
var MAX_PLAN_DAYS = 4;
function clampPlanDays(n, fallback = MAX_PLAN_DAYS) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 1) return fallback;
  return Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(v)));
}
function clampDayNum(n, total = MAX_PLAN_DAYS) {
  const max = clampPlanDays(total, MAX_PLAN_DAYS);
  const v = Number(n);
  if (!Number.isFinite(v) || v < 1) return 1;
  return Math.min(max, Math.max(1, Math.round(v)));
}
function cnDate(iso) {
  const d = /* @__PURE__ */ new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}\u6708${d.getDate()}\u65E5`;
}
function addDays(iso, n) {
  const d = /* @__PURE__ */ new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + n);
  const pad = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dayLabel(dates, n) {
  const start = dates?.start ?? DEFAULT_PLAN_DATES.start;
  return cnDate(addDays(start, n - 1));
}
function rangeLabel(dates) {
  const d = dates ?? DEFAULT_PLAN_DATES;
  return `${cnDate(d.start)}\u2014${cnDate(d.end)}`;
}
function nightsBetween(dates) {
  const d = dates ?? DEFAULT_PLAN_DATES;
  const a = (/* @__PURE__ */ new Date(`${d.start}T00:00:00`)).getTime();
  const b = (/* @__PURE__ */ new Date(`${d.end}T00:00:00`)).getTime();
  const n = Math.round((b - a) / 864e5);
  return Number.isFinite(n) && n > 0 ? n : 2;
}
function daysBetween(dates) {
  return clampPlanDays(nightsBetween(dates) + 1, 3);
}

// ../web/src/data/planParams.ts
var CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;
function isClock(v) {
  return typeof v === "string" && CLOCK.test(v);
}
function normalizePlanParams(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const r = raw;
  const out = {};
  if (isClock(r.startTime)) out.startTime = r.startTime;
  const shift = Number(r.shiftMinutes);
  if (Number.isFinite(shift) && shift !== 0 && Math.abs(shift) <= 480) out.shiftMinutes = Math.round(shift);
  if (typeof r.removeSpot === "string" && r.removeSpot.trim()) out.removeSpot = r.removeSpot.trim().slice(0, 30);
  const st = r.spotTime;
  if (st && typeof st.spot === "string" && st.spot.trim() && isClock(st.time)) {
    out.spotTime = { spot: st.spot.trim().slice(0, 30), time: st.time };
  }
  if (r.editOnly === true) out.editOnly = true;
  if (r.hotelSlot === "\u8212\u9002\u578B" || r.hotelSlot === "\u7ECF\u6D4E\u578B" || r.hotelSlot === "\u6C11\u5BBF" || r.hotelSlot === "swapped") {
    out.hotelSlot = r.hotelSlot;
  }
  return Object.keys(out).length ? out : void 0;
}
function clockMinutes(v) {
  const m = v.match(CLOCK);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// ../web/src/data/crowd.ts
function shiftTime(time, minutes) {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(23 * 60 + 30, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
function markChanged(base, day) {
  const byId = new Map(base.spots.map((s) => [s.id, s]));
  return {
    ...day,
    spots: day.spots.map((s) => {
      const before = byId.get(s.id);
      const moved = !before || before.time !== s.time || before.name !== s.name || before.meta !== s.meta;
      return moved ? { ...s, changed: true } : s;
    })
  };
}
function getCrowdSpot(content, id) {
  return content.crowdedSpots[id];
}
function getAlternatives(content, id) {
  return content.alternatives[id] ?? [];
}
function applySpotSwaps(days, swaps, content) {
  const entries = Object.entries(swaps);
  if (entries.length === 0) return days;
  const mapped = days.map((day) => {
    let route = day.route;
    const spots = day.spots.map((spot) => {
      const replacementId = swaps[spot.id];
      if (!replacementId) return spot;
      const alt = getAlternatives(content, spot.id).find((a) => a.id === replacementId);
      if (!alt) return spot;
      route = route.replace(spot.name, alt.name);
      return {
        ...spot,
        id: `${spot.id}->${alt.id}`,
        name: alt.name,
        desc: alt.desc,
        img: alt.img,
        meta: `${alt.meta} \xB7 \u5DF2\u66FF\u6362`
      };
    });
    return { ...day, spots, route };
  });
  return content.rules.applySpotSwaps ? content.rules.applySpotSwaps(mapped, swaps) : mapped;
}
function adjustDay(day, kind, planDay, content) {
  if (!kind || !planDay || day.n !== planDay) return day;
  if (kind === "hotel") return day;
  const base = content.daysBase.find((d) => d.n === day.n) ?? day;
  const special = content.rules.adjustDay?.(day, kind, base);
  if (special) return special;
  const shifted = (s, minutes, note) => ({
    ...s,
    time: shiftTime(s.time, minutes),
    meta: s.meta ? `${s.meta.replace(/ · (接驳少走|已顺延.*|下午顺延|上午留空)$/, "")} \xB7 ${note}` : note
  });
  if (kind === "cut") {
    const spots = day.spots;
    if (spots.length === 0) return day;
    const idx = spots.length >= 3 ? Math.min(spots.length - 2, Math.max(1, Math.floor(spots.length / 2))) : spots.length - 1;
    const removed = spots[idx];
    const kept = spots.filter((_, i) => i !== idx);
    const shortName = (v) => v.replace(/午餐$/, "");
    const route = kept.map((v) => shortName(v.name)).join(" \u2192 ");
    return {
      ...day,
      summary: `\u5C11\u53BB\u300C${shortName(removed.name)}\u300D \xB7 \u4E0B\u5348\u7559\u51FA\u5B8C\u6574\u4F11\u606F\u65F6\u95F4`,
      route,
      spots: kept.map(
        (v, i) => i === kept.length - 1 ? {
          ...v,
          meta: v.meta ? `${v.meta.replace(/ · (接驳少走|已顺延.*)$/, "")} \xB7 \u5C11\u53BB\u4E00\u7AD9 \xB7 \u4E0B\u5348\u4F11\u606F` : "\u5C11\u53BB\u4E00\u7AD9 \xB7 \u4E0B\u5348\u4F11\u606F"
        } : v
      )
    };
  }
  if (kind === "relax") {
    const from = content.rules.relaxFrom ?? 1;
    return {
      ...day,
      summary: "\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u8336\u9986\u4F11\u606F\uFF0C\u540E\u9762\u6574\u4F53\u987A\u5EF6",
      spots: day.spots.map((s, i) => i < from ? s : shifted(s, 60, "\u5DF2\u987A\u5EF6 1 \u5C0F\u65F6"))
    };
  }
  if (kind === "busy") {
    if (day.n === 1 && content.rules.busyFirstDay) return content.rules.busyFirstDay(day);
    return {
      ...day,
      summary: "\u4E0A\u5348\u7559\u7A7A \xB7 \u5168\u5929\u987A\u5EF6 2 \u5C0F\u65F6",
      spots: day.spots.map((s, i) => shifted(s, 120, i === 0 ? "\u4E0A\u5348\u7559\u7A7A" : "\u5DF2\u987A\u5EF6 2 \u5C0F\u65F6"))
    };
  }
  if (day.n === 1) return day;
  return {
    ...day,
    summary: "\u666F\u70B9\u4E4B\u95F4\u5B89\u6392\u63A5\u9A73\uFF0C\u5C11\u8D70\u7EA6 1.2 \u516C\u91CC",
    spots: day.spots.map((s, i) => i === 0 ? s : shifted(s, 30, "\u63A5\u9A73\u5C11\u8D70"))
  };
}
var STOP_GAP = 15;
function minutesOf(meta, fallback = 120) {
  if (!meta) return fallback;
  const hour = meta.match(/(\d+(?:\.\d+)?)\s*小时/);
  if (hour) return Math.round(Number(hour[1]) * 60);
  const min = meta.match(/(\d+)\s*分钟/);
  if (min) return Number(min[1]);
  return fallback;
}
function fmtMins(m) {
  if (m < 60) return `${m} \u5206\u949F`;
  const h = m / 60;
  return Number.isInteger(h) ? `${h} \u5C0F\u65F6` : `${h.toFixed(1)} \u5C0F\u65F6`;
}
function applyGuidePlan(day, spotId, route, guideId) {
  const idx = day.spots.findIndex((s) => baseSpotId(s.id) === spotId);
  if (idx < 0) return day;
  const origin = day.spots[idx];
  const before = day.spots.slice(0, idx);
  const originMins = minutesOf(origin.meta, 120);
  const key = (name) => name.replace(/[（）()·、,，\s]/g, "");
  const stopKeys = route.stops.map((s) => key(s.name));
  const covered = new Set(route.covers ?? []);
  const after = day.spots.slice(idx + 1).filter((s) => {
    if (s.id === "hotel") return true;
    if (covered.has(baseSpotId(s.id))) return false;
    const k = key(s.name);
    return !stopKeys.some((x) => x.includes(k) || k.includes(x));
  });
  let t = origin.time;
  const rows = route.stops.map((stop, i) => {
    const row = {
      id: `${origin.id}~${i + 1}`,
      time: t,
      name: stop.name,
      desc: stop.desc,
      img: stop.img,
      meta: `\u7EA6 ${fmtMins(stop.mins)}`,
      anchor: baseSpotId(origin.id),
      guideId,
      changed: true
    };
    t = shiftTime(t, stop.mins + STOP_GAP);
    return row;
  });
  const newMins = route.stops.reduce((n, s) => n + s.mins, 0) + STOP_GAP * Math.max(0, route.stops.length - 1);
  const delta = newMins - originMins;
  const tail = after.map(
    (s) => delta === 0 ? s : { ...s, time: shiftTime(s.time, delta), changed: true }
  );
  const merged = [...before, ...rows, ...tail];
  return {
    ...day,
    summary: `\u6309\u300A${route.title}\u300B\u91CD\u6392 \xB7 ${route.stops.length} \u7AD9`,
    route: merged.filter((s) => s.id !== "hotel").map((s) => s.name).join(" \u2192 "),
    spots: merged
  };
}
function addHotel(day, hotel, changed) {
  if (day.spots.some((s) => s.id === "hotel")) return day;
  const last = day.spots[day.spots.length - 1];
  return {
    ...day,
    summary: `${day.summary} \xB7 \u665A\u4E0A\u4F4F${hotel.name}`,
    spots: [
      ...day.spots,
      {
        id: "hotel",
        time: shiftTime(last?.time ?? "19:00", 120),
        name: `\u4F4F\u5BBF \xB7 ${hotel.name}`,
        desc: hotel.desc,
        img: IMG.hotel,
        meta: hotel.meta,
        changed: changed || void 0
      }
    ]
  };
}
function applyEditParams(day, params) {
  if (!params) return day;
  let out = day;
  const notes = [];
  if (params.startTime) {
    const idx = out.spots.findIndex((s) => s.id !== "hotel");
    const first = out.spots[idx];
    const from = clockMinutes(first?.time ?? "");
    const to = clockMinutes(params.startTime);
    if (idx >= 0 && from !== null && to !== null && from !== to) {
      const delta = to - from;
      out = {
        ...out,
        spots: out.spots.map(
          (s, i) => i === idx || s.id !== "hotel" ? { ...s, time: shiftTime(s.time, delta), changed: true } : s
        )
      };
      notes.push(`\u9996\u7AD9\u6539\u5230 ${params.startTime} \xB7 \u540E\u7EED\u7AD9\u70B9\u540C\u6B65${delta > 0 ? "\u987A\u5EF6" : "\u63D0\u524D"}`);
    }
  }
  if (params.shiftMinutes) {
    out = {
      ...out,
      spots: out.spots.map((s) => ({ ...s, time: shiftTime(s.time, params.shiftMinutes), changed: true }))
    };
    notes.push(`\u5168\u5929${params.shiftMinutes > 0 ? "\u987A\u5EF6" : "\u63D0\u524D"} ${Math.abs(params.shiftMinutes)} \u5206\u949F`);
  }
  if (params.spotTime) {
    const key = params.spotTime.spot;
    const hit = out.spots.find(
      (s) => s.id === key || baseSpotId(s.id) === key || s.name.includes(key) || key.includes(s.name)
    );
    if (hit) {
      out = {
        ...out,
        spots: out.spots.map((s) => s === hit ? { ...s, time: params.spotTime.time, changed: true } : s)
      };
      notes.push(`${hit.name} \u6539\u5230 ${params.spotTime.time}`);
    }
  }
  if (params.removeSpot) {
    const key = params.removeSpot;
    const hit = out.spots.find(
      (s) => s.id !== "hotel" && (s.id === key || baseSpotId(s.id) === key || s.name.includes(key) || key.includes(s.name))
    );
    if (hit) {
      const spots = out.spots.filter((s) => s !== hit);
      out = {
        ...out,
        route: spots.filter((s) => s.id !== "hotel").map((s) => s.name.replace(/午餐$/, "")).join(" \u2192 "),
        spots: spots.map((s, i) => i === spots.length - 1 ? { ...s, changed: true } : s)
      };
      notes.push(`\u53D6\u6D88\u300C${hit.name.replace(/午餐$/, "")}\u300D`);
    }
  }
  return notes.length ? { ...out, summary: notes.join(" \xB7 ") } : out;
}
function buildDays(input, content) {
  const {
    kind = null,
    swaps = {},
    planDay = null,
    edits = {},
    total = MAX_PLAN_DAYS,
    hotel = null,
    guides = {}
  } = input;
  const kindOf = (n) => {
    const edit = edits[n];
    if (edit?.params?.editOnly) return null;
    return edit?.kind ?? (planDay === n ? kind : null);
  };
  let days = content.daysBase.slice(0, clampPlanDays(total, MAX_PLAN_DAYS)).map((d) => {
    const k = kindOf(d.n);
    let out = d;
    if (k === "walk" && d.n === 1 && content.rules.walkFirstDay) {
      out = markChanged(d, content.rules.walkFirstDay);
    } else if (k) {
      const adjusted = adjustDay({ ...d }, k, d.n, content);
      if (adjusted !== d) out = markChanged(d, adjusted);
    }
    const params = edits[d.n]?.params;
    if (params) out = applyEditParams(out, params);
    return out === d ? d : markChanged(d, out);
  });
  if (content.rules.postAdjust) days = content.rules.postAdjust(days, kindOf);
  days = applySpotSwaps(days, swaps, content);
  days = days.map((d) => {
    const pick = guides[d.n];
    if (!pick) return d;
    const route = getSpotRoute(pick.spotId, pick.guideId);
    if (!route) return d;
    return applyGuidePlan(d, pick.spotId, route, pick.guideId);
  });
  const hotelSlot = Object.values(edits).map((e) => e.params?.hotelSlot).find((slot) => !!slot);
  const swappedHotel = !!hotelSlot || kind === "hotel" || Object.values(edits).some((e) => e.kind === "hotel" && !e.params?.editOnly);
  const hotelInfo = hotelSlot ? hotelSlot === "swapped" ? content.hotelSwapped : content.hotels[hotelSlot] : swappedHotel ? content.hotelSwapped : isHotelPref(hotel) ? content.hotels[hotel] : null;
  const nights = Math.max(0, days.length - 1);
  if (hotelInfo && nights > 0) {
    days = days.map((d, i) => i < nights ? addHotel(d, hotelInfo, swappedHotel) : d);
  }
  return days;
}

// ../web/src/data/advice.ts
function adviceClock(stage, days, day, tick) {
  if (stage === "during") {
    const d = days.find((x) => x.n === day) ?? days[0];
    const cur = d?.spots.find((s) => s.id !== "hotel");
    return (clockMinutes(cur?.time ?? "11:00") ?? 11 * 60) + 20 + tick % 4 * 5;
  }
  return 12 * 60 + tick % 3 * 5;
}
function peakWindow(peak) {
  const m = peak.match(/(\d{1,2}):(\d{2})\s*[–\-~至到]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
}
function inPeak(spot, at) {
  const w = peakWindow(spot.peak);
  return !!w && at >= w[0] - 30 && at <= w[1] + 30;
}
function liveCrowd(spot, at, tick) {
  const base = inPeak(spot, at) ? spot.crowd : Math.round(spot.crowd * 0.55);
  const jitter = (tick % 5 - 2) * 2;
  return Math.max(10, Math.min(99, base + jitter));
}
function liveWait(spot, at) {
  const n = Number((spot.wait.match(/\d+/) ?? ["40"])[0]);
  return `\u7EA6 ${inPeak(spot, at) ? n : Math.max(10, Math.round(n * 0.5))} \u5206\u949F`;
}
function findSpot(days, id) {
  for (const d of days) {
    const spot = d.spots.find((s) => baseSpotId(s.id) === id);
    if (spot) return { day: d, spot };
  }
  return null;
}
function suppressed(id, log, nowTs) {
  const e = log[id];
  if (!e) return false;
  if (e.status !== "snoozed") return true;
  return (e.until ?? 0) > nowTs;
}
var RANK = { urgent: 0, normal: 1, low: 2 };
function pickVariant(pool, seed, day) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = hash * 31 + seed.charCodeAt(i) >>> 0;
  return pool[(hash + Math.max(1, day) - 1) % pool.length];
}
var RECORD_COPY = [
  {
    title: (s) => `\u5728${s.name}\uFF0C\u8BB0\u4E00\u7B14\u5427`,
    lead: (s) => `\u73B0\u5728\u6B63\u5728${s.name}\uFF0C\u62CD\u5F20\u7167\u3001\u5199\u4E24\u53E5\u611F\u53D7\uFF0C\u7ED3\u675F\u540E\u4F1A\u81EA\u52A8\u6574\u7406\u8FDB\u653B\u7565\u8349\u7A3F\u3002`,
    cta: "\u4E0A\u4F20\u56FE\u7247\u4E0E\u611F\u53D7",
    keep: "\u5148\u4E0D\u7528",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u8981\u4E0D\u8981\u987A\u624B\u8BB0\u4E00\u5F20\u7167\u7247\u548C\u4E00\u53E5\u611F\u53D7\uFF1F\u7ED3\u675F\u65C5\u884C\u65F6\u6211\u4F1A\u628A\u5B83\u6574\u7406\u8FDB\u653B\u7565\u8349\u7A3F\u3002`
  },
  {
    title: (s) => `\u7ED9${s.name}\u7559\u6BB5\u56DE\u5FC6`,
    lead: (s) => `\u5230\u4E86${s.name}\uFF0C\u4E0D\u59A8\u505C\u4E24\u5206\u949F\uFF1A\u4E00\u5F20\u7167\u7247\u52A0\u4E00\u53E5\u8BDD\uFF0C\u5C31\u662F\u8FD9\u8D9F\u65C5\u884C\u6700\u9C9C\u6D3B\u7684\u6CE8\u811A\u3002`,
    cta: "\u8BB0\u4E0B\u8FD9\u4E00\u523B",
    keep: "\u665A\u70B9\u518D\u8BB0",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u6709\u6CA1\u6709\u54EA\u4E2A\u77AC\u95F4\u60F3\u7559\u4F4F\uFF1F\u62CD\u5F20\u7167\u3001\u5199\u4E24\u53E5\uFF0C\u6211\u5E2E\u4F60\u6536\u8FDB\u8FD9\u8D9F\u884C\u7A0B\u3002`
  },
  {
    title: (s) => `\u6B64\u523B\u7684${s.name}\uFF0C\u503C\u5F97\u8BB0\u4E0B`,
    lead: (s) => `\u6B63\u5728${s.name}\u3002\u628A\u773C\u524D\u8BA9\u4F60\u505C\u4E0B\u6765\u7684\u7EC6\u8282\u5199\u4E0B\u6765\uFF0C\u7167\u7247\u548C\u611F\u53D7\u4F1A\u81EA\u52A8\u6536\u8FDB\u653B\u7565\u8349\u7A3F\u3002`,
    cta: "\u62CD\u7167\u5199\u611F\u53D7",
    keep: "\u6682\u65F6\u4E0D\u7528",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u628A\u773C\u524D\u6700\u559C\u6B22\u7684\u753B\u9762\u62CD\u4E0B\u6765\u3001\u5199\u4E00\u53E5\u5FC3\u60C5\uFF0C\u600E\u4E48\u6837\uFF1F`
  },
  {
    title: (s) => `\u628A${s.name}\u88C5\u8FDB\u65C5\u884C\u624B\u8D26`,
    lead: (s) => `\u522B\u6025\u7740\u8D76\u5F80\u4E0B\u4E00\u7AD9\uFF0C\u5728${s.name}\u7559\u4E00\u5F20\u7167\u7247\u3001\u8BB0\u4E00\u53E5\u5FC3\u60C5\uFF0C\u7ED3\u675F\u65F6\u5C31\u80FD\u76F4\u63A5\u751F\u6210\u56FE\u6587\u6E38\u8BB0\u3002`,
    cta: "\u5199\u8FDB\u65C5\u884C\u624B\u8D26",
    keep: "\u5148\u901B\u901B",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u8981\u4E0D\u8981\u7ED9\u8FD9\u4E00\u7AD9\u6DFB\u4E00\u5F20\u7167\u7247\u548C\u4E00\u53E5\u624B\u8D26\uFF1F\u7ED3\u675F\u65C5\u884C\u65F6\u6211\u6765\u5E2E\u4F60\u6574\u7406\u3002`
  },
  {
    title: (s) => `${s.name}\u5230\u4E86\uFF0C\u5199\u4E24\u53E5\u5427`,
    lead: (s) => `${s.name}\u7684\u7B2C\u4E00\u5370\u8C61\u6700\u771F\u5B9E\u3002\u968F\u624B\u62CD\u4E00\u5F20\u3001\u5199\u4E24\u53E5\uFF0C\u54EA\u6015\u53EA\u6709\u51E0\u4E2A\u5B57\uFF0C\u4E5F\u4F1A\u6210\u4E3A\u653B\u7565\u91CC\u6700\u597D\u770B\u7684\u90E8\u5206\u3002`,
    cta: "\u8BB0\u5F55\u8FD9\u4E00\u7AD9",
    keep: "\u665A\u70B9\u518D\u8BF4",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u5BF9\u8FD9\u91CC\u7684\u7B2C\u4E00\u5370\u8C61\u662F\u4EC0\u4E48\uFF1F\u8BB0\u4E0B\u6765\u5427\uFF0C\u7167\u7247\u548C\u6587\u5B57\u90FD\u80FD\u653E\u8FDB\u884C\u7A0B\u8349\u7A3F\u3002`
  },
  {
    title: (s) => `${s.name}\uFF0C\u522B\u53EA\u8DEF\u8FC7`,
    lead: (s) => `${s.name}\u8FD9\u4E00\u7AD9\u53EF\u4EE5\u6162\u4E00\u70B9\uFF1A\u62CD\u4E0B\u6700\u60F3\u8BB0\u4F4F\u7684\u753B\u9762\uFF0C\u518D\u7559\u4E00\u53E5\u5F53\u65F6\u7684\u5FC3\u60C5\u3002`,
    cta: "\u7559\u4E0B\u8FD9\u4E00\u7AD9",
    keep: "\u5148\u4E0D\u8BB0\u5F55",
    chat: (s) => `\u4F60\u73B0\u5728\u5728${s.name}\uFF0C\u522B\u53EA\u5306\u5306\u8DEF\u8FC7\uFF0C\u62CD\u4E00\u5F20\u6700\u60F3\u7559\u4F4F\u7684\u7167\u7247\u3001\u5199\u4E00\u53E5\u611F\u53D7\u600E\u4E48\u6837\uFF1F`
  }
];
var PHOTO_COPY = [
  {
    title: (s) => `${s.name} \u5149\u7EBF\u6B63\u597D`,
    lead: (s) => `${s.time} \u524D\u540E\u7684\u5149\u7EBF\u6700\u9002\u5408\u62CD${s.name}\uFF0C\u4E0D\u7528\u6539\u884C\u7A0B\uFF0C\u7559\u70B9\u65F6\u95F4\u6162\u6162\u8D70\u5C31\u597D\u3002`,
    cta: "\u77E5\u9053\u4E86",
    keep: "\u4E0D\u518D\u63D0\u9192",
    chat: (s) => `${s.name}\u5728 ${s.time} \u9644\u8FD1\u5149\u7EBF\u6700\u597D\uFF0C\u8FD9\u7AD9\u4E0D\u7528\u8D76\uFF0C\u7559\u70B9\u65F6\u95F4\u62CD\u7167\u5C31\u884C\u3002`
  },
  {
    title: (s) => `\u522B\u9519\u8FC7${s.name}\u7684\u66AE\u8272`,
    lead: (s) => `${s.time} \u7684${s.name}\u5F00\u59CB\u6709\u6C1B\u56F4\u4E86\uFF0C\u6162\u4E0B\u6765\u591A\u5F85\u4E00\u4F1A\u513F\uFF0C\u968F\u624B\u62CD\u90FD\u5BB9\u6613\u51FA\u7247\u3002`,
    cta: "\u6536\u5230",
    keep: "\u4E0D\u7528\u518D\u63D0",
    chat: (s) => `${s.name}\u5230\u4E86\u66AE\u8272\u65F6\u5206\u4F1A\u66F4\u51FA\u7247\uFF0C${s.time} \u8FD9\u4E00\u7AD9\u53EF\u4EE5\u591A\u7559\u4E00\u70B9\u65F6\u95F4\uFF0C\u4E0D\u7528\u8D76\u3002`
  },
  {
    title: (s) => `${s.name}\uFF0C\u5929\u8272\u6B63\u9002\u5408\u62CD\u7167`,
    lead: (s) => `\u5EFA\u8BAE\u628A${s.name}\u7684\u62CD\u7167\u65F6\u95F4\u653E\u5728 ${s.time} \u524D\u540E\uFF0C\u987A\u7740\u5149\u7EBF\u8D70\uFF0C\u4E0D\u7528\u989D\u5916\u6539\u884C\u7A0B\u3002`,
    cta: "\u8BB0\u4E0B\u4E86",
    keep: "\u4E0D\u518D\u63D0\u9192",
    chat: (s) => `${s.name}\u5728 ${s.time} \u524D\u540E\u6700\u9002\u5408\u62CD\u7167\uFF0C\u8BB0\u5F97\u7ED9\u624B\u673A\u7559\u70B9\u7535\u3002`
  },
  {
    title: (s) => `\u7559\u4E00\u70B9\u65F6\u95F4\u7ED9${s.name}\u7684\u591C\u8272`,
    lead: (s) => `${s.time} \u7684${s.name}\u706F\u5149\u548C\u5929\u8272\u6700\u597D\u770B\uFF0C\u62CD\u5B8C\u518D\u8D70\u4E5F\u4E0D\u8FDF\u3002`,
    cta: "\u597D\u7684",
    keep: "\u4E0D\u7528\u518D\u63D0\u9192",
    chat: (s) => `${s.name}\u5165\u591C\u540E\u7684\u5149\u7EBF\u5F88\u68D2\uFF0C${s.time} \u8FD9\u4E00\u7AD9\u522B\u6025\u7740\u8D70\uFF0C\u7559\u51E0\u5206\u949F\u62CD\u7167\u5427\u3002`
  },
  {
    title: (s) => `${s.name}\u7684\u9EC4\u91D1\u62CD\u6444\u65F6\u6BB5`,
    lead: (s) => `${s.time} \u524D\u540E\u662F${s.name}\u6700\u51FA\u7247\u7684\u65F6\u6BB5\uFF0C\u8FB9\u8D70\u8FB9\u62CD\uFF0C\u522B\u628A\u65F6\u95F4\u6392\u5F97\u592A\u7D27\u3002`,
    cta: "\u77E5\u9053\u4E86",
    keep: "\u4E0D\u518D\u63D0\u9192",
    chat: (s) => `${s.name}\u5728 ${s.time} \u524D\u540E\u662F\u62CD\u7167\u7684\u9EC4\u91D1\u65F6\u6BB5\uFF0C\u6162\u6162\u901B\u3001\u987A\u624B\u62CD\u51E0\u5F20\u3002`
  }
];
var TRANSFER_COPY = [
  {
    title: () => "\u4E0B\u4E00\u7AD9\u53EF\u80FD\u8D76\u4E0D\u4E0A",
    lead: (cur, next, gap) => `${cur.name} \u5230 ${next.name} \u4E4B\u95F4\u53EA\u9694 ${gap} \u5206\u949F\uFF0C\u8FD8\u8981\u7B97\u4E0A 15 \u5206\u949F\u63A5\u9A73\uFF0C\u5BB9\u6613\u538B\u7F29\u4F53\u9A8C\u3002`,
    cta: "\u987A\u5EF6 30 \u5206\u949F",
    keep: "\u4FDD\u6301\u539F\u8BA1\u5212",
    chat: (cur, next, gap, day) => `\u7B2C ${day} \u5929 ${cur.name} \u5230 ${next.name} \u53EA\u9694 ${gap} \u5206\u949F\uFF0C\u52A0\u4E0A 15 \u5206\u949F\u63A5\u9A73\u6709\u70B9\u8D76\uFF0C\u8981\u4E0D\u8981\u628A\u5F53\u5929\u6574\u4F53\u987A\u5EF6 30 \u5206\u949F\uFF1F`
  },
  {
    title: (cur, next) => `${cur.name}\u5230${next.name}\u6709\u70B9\u8D76`,
    lead: (cur, _next, gap) => `${cur.name} \u5230\u4E0B\u4E00\u7AD9\u53EA\u6709 ${gap} \u5206\u949F\uFF0C\u7559\u7ED9\u63A5\u9A73\u7684\u65F6\u95F4\u4E0D\u591F 15 \u5206\u949F\uFF0C\u8D70\u8D77\u6765\u4F1A\u6BD4\u8F83\u614C\u3002`,
    cta: "\u6574\u4F53\u987A\u5EF6 30 \u5206\u949F",
    keep: "\u8FD8\u662F\u6309\u539F\u8BA1\u5212",
    chat: (cur, next, gap, day) => `\u7B2C ${day} \u5929\u4ECE${cur.name}\u5230${next.name}\u53EA\u6709 ${gap} \u5206\u949F\uFF0C\u63A5\u9A73\u65F6\u95F4\u6709\u70B9\u7D27\uFF0C\u8981\u4E0D\u8981\u628A\u5F53\u5929\u6574\u4F53\u5F80\u540E\u632A 30 \u5206\u949F\uFF1F`
  },
  {
    title: (cur, next) => `${cur.name}\u4E4B\u540E\u522B\u8D76${next.name}`,
    lead: (cur, next, gap) => `${cur.name} \u5230 ${next.name} \u4E4B\u95F4\u53EA\u6709 ${gap} \u5206\u949F\uFF0C\u518D\u52A0\u4E0A\u7EA6 15 \u5206\u949F\u63A5\u9A73\uFF0C\u5EFA\u8BAE\u7ED9\u8FD9\u4E00\u7A0B\u677E\u677E\u7ED1\u3002`,
    cta: "\u591A\u7559 30 \u5206\u949F",
    keep: "\u5148\u4E0D\u6539",
    chat: (cur, next, gap, day) => `\u7B2C ${day} \u5929${cur.name}\u5230${next.name}\u8FD9\u7A0B\u53EA\u6709 ${gap} \u5206\u949F\uFF0C\u52A0\u4E0A\u63A5\u9A73\u592A\u8D76\u4E86\uFF0C\u8981\u4E0D\u8981\u628A\u5F53\u5929\u6574\u4F53\u987A\u5EF6 30 \u5206\u949F\uFF1F`
  },
  {
    title: (cur) => `${cur.name}\u8FD9\u4E00\u7AD9\uFF0C\u63A5\u9A73\u6709\u70B9\u7D27`,
    lead: (cur, next, gap) => `${cur.name} \u540E\u9762\u7684 ${next.name} \u53EA\u7559\u4E86 ${gap} \u5206\u949F\uFF0C\u7B97\u4E0A 15 \u5206\u949F\u63A5\u9A73\uFF0C\u505C\u4E0B\u6765\u7684\u65F6\u95F4\u4F1A\u88AB\u538B\u5F97\u5F88\u77ED\u3002`,
    cta: "\u8FD9\u4E00\u7A0B\u6162\u4E00\u70B9",
    keep: "\u6309\u539F\u8BA1\u5212\u8D70",
    chat: (cur, next, gap, day) => `\u7B2C ${day} \u5929${cur.name}\u4E4B\u540E\u8981\u8D76${next.name}\uFF0C\u4E2D\u95F4\u53EA\u6709 ${gap} \u5206\u949F\uFF0C\u8981\u4E0D\u8981\u628A\u5F53\u5929\u6574\u4F53\u987A\u5EF6 30 \u5206\u949F\uFF0C\u7559\u51FA\u63A5\u9A73\u65F6\u95F4\uFF1F`
  }
];
function evaluateAdvice(ctx) {
  const {
    stage,
    content,
    days,
    day,
    nowMinutes,
    nowTs,
    tick,
    planDates,
    planEdits,
    spotSwaps,
    records,
    adviceLog
  } = ctx;
  if (stage === "after" || days.length === 0) return [];
  const list = [];
  const push = (a) => list.push(a);
  const currentDay = days.find((x) => x.n === day) ?? days[0];
  const nonHotel = (d) => d.spots.filter((s) => s.id !== "hotel");
  const dayText = dayLabel(planDates, currentDay.n);
  const crowdId = content.crowdSpotId;
  const cs = getCrowdSpot(content, crowdId);
  const hit = findSpot(days, crowdId);
  if (cs && hit && hit.day.n === currentDay.n && !spotSwaps[crowdId]) {
    const at = clockMinutes(hit.spot.time) ?? nowMinutes;
    const crowd = liveCrowd(cs, at, tick);
    const wait = liveWait(cs, at);
    if (crowd >= 60) {
      const alts = getAlternatives(content, crowdId);
      push({
        id: `crowd-${content.id}-${crowdId}-${hit.day.n}`,
        kind: "crowd",
        stage: "both",
        priority: stage === "during" ? "urgent" : "normal",
        badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u9910\u5385\u6392\u961F",
        title: "\u8981\u4E0D\u8981\u6362\u4E00\u5BB6\u9910\u5385\uFF1F",
        lead: `\u68C0\u6D4B\u5230\u4F60\u8BA1\u5212\u4E2D\u7684 ${cs.name} \u5728 ${hit.spot.time} \u8FD9\u4E2A\u65F6\u95F4\u6BB5\u4EBA\u592A\u591A\uFF0C\u524D\u5F80\u53EF\u80FD\u4F1A\u5F71\u54CD\u4F53\u9A8C\u3002`,
        metric: {
          label: `${cs.name} \xB7 \u5F53\u524D\u62E5\u6324\u5EA6`,
          value: `${crowd}%`,
          percent: crowd,
          foot: `\u9AD8\u5CF0 ${cs.peak} \xB7 \u9884\u8BA1\u6392\u961F ${wait}`
        },
        note: cs.note,
        primaryLabel: "\u6362\u4E00\u5BB6\u9910\u5385",
        sheetLead: "\u5DF2\u6309\u300C\u79BB\u539F\u9910\u5385\u8FD1\u3001\u53E3\u5473\u76F8\u8FD1\u3001\u4EBA\u6D41\u66F4\u4F4E\u300D\u7B5B\u9009\uFF0C\u9009\u62E9\u540E\u4F1A\u81EA\u52A8\u540C\u6B65\u65F6\u95F4\u8F74\u548C\u8DEF\u7EBF\u56FE\u3002",
        options: alts.map((a) => ({
          id: a.id,
          title: a.name,
          desc: a.desc,
          meta: a.meta,
          img: a.img,
          crowd: a.crowd,
          action: { type: "swap", spotId: crowdId, alternativeId: a.id }
        })),
        keepLabel: "\u4FDD\u7559\u539F\u8BA1\u5212",
        chatText: `\u6211\u770B\u5230${cs.name}\u5728${hit.spot.time}\u649E\u4E0A\u5348\u9910\u9AD8\u5CF0\uFF0C\u5F53\u524D\u62E5\u6324\u5EA6 ${crowd}%\u3001\u9884\u8BA1\u7B49\u4F4D ${wait}\u3002\u8981\u6211\u5E2E\u4F60\u6362\u6210\u9644\u8FD1\u4EBA\u5C11\u7684\u9910\u5385\u5417\uFF1F`,
        day: hit.day.n
      });
    }
  }
  if (stage === "before") {
    const need = nonHotel(currentDay).filter((s) => /灵隐寺|熊猫基地|苏州博物馆/.test(s.name)).map((s) => ({ d: currentDay, s }))[0];
    if (need) {
      push({
        id: `booking-${content.id}-${need.d.n}-${baseSpotId(need.s.id)}`,
        kind: "booking",
        stage: "before",
        priority: "normal",
        badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u9700\u8981\u9884\u7EA6",
        title: `${need.s.name} \u8BB0\u5F97\u63D0\u524D\u9884\u7EA6`,
        lead: `\u7B2C ${need.d.n} \u5929 ${need.s.time} \u5B89\u6392\u4E86${need.s.name}\uFF0C\u70ED\u95E8\u65F6\u6BB5\u8981\u63D0\u524D\u5728\u516C\u4F17\u53F7\u9884\u7EA6\uFF0C\u73B0\u573A\u6392\u961F\u4F1A\u6BD4\u8F83\u4E45\u3002`,
        primaryLabel: "\u770B\u770B\u8FD9\u7BC7\u653B\u7565",
        primary: { type: "navigate", to: spotGuidePath(baseSpotId(need.s.id), need.s.guideId) },
        keepLabel: "\u77E5\u9053\u4E86",
        chatText: `${need.s.name}\u5728\u70ED\u95E8\u65F6\u6BB5\u9700\u8981\u63D0\u524D\u9884\u7EA6\uFF0C\u8981\u4E0D\u8981\u6211\u5E2E\u4F60\u628A\u8FD9\u5929\u632A\u5230\u65E9\u4E0A\u4EBA\u5C11\u7684\u65F6\u5019\uFF1F`,
        day: need.d.n
      });
    }
  }
  const firstSpot = nonHotel(days[0])[0];
  const firstAt = clockMinutes(firstSpot?.time ?? "");
  if (stage === "before" && currentDay.n === 1 && firstSpot && firstAt !== null && firstAt < 8 * 60 + 30) {
    push({
      id: `timing-${content.id}-early`,
      kind: "timing",
      stage: "before",
      priority: "normal",
      badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u51FA\u53D1\u65F6\u95F4",
      title: "\u7B2C\u4E00\u5929\u51FA\u53D1\u6709\u70B9\u65E9",
      lead: `\u9996\u7AD9 ${firstSpot.name} \u6392\u5728 ${firstSpot.time}\uFF0C\u5E26\u7740\u884C\u674E\u8D76\u8FC7\u53BB\u4F1A\u6BD4\u8F83\u7D27\u3002`,
      metric: { label: "\u5F53\u524D\u9996\u7AD9", value: firstSpot.time, foot: "\u5EFA\u8BAE\u6539\u5230 09:00 \u51FA\u53D1" },
      primaryLabel: "\u6539\u5230 09:00 \u51FA\u53D1",
      primary: {
        type: "applyPlan",
        kind: "walk",
        day: 1,
        summary: "\u9996\u7AD9\u6539\u5230 09:00 \xB7 \u540E\u7EED\u7AD9\u70B9\u540C\u6B65\u987A\u5EF6",
        params: { startTime: "09:00" }
      },
      keepLabel: "\u4FDD\u6301\u539F\u8BA1\u5212",
      chatText: `\u7B2C\u4E00\u5929 ${firstSpot.time} \u5C31\u51FA\u53D1\u6709\u70B9\u8D76\uFF0C\u8981\u4E0D\u8981\u628A\u9996\u7AD9\u632A\u5230 09:00\uFF0C\u540E\u9762\u7AD9\u70B9\u8DDF\u7740\u987A\u5EF6\uFF1F`,
      day: 1
    });
  }
  const stops = nonHotel(currentDay);
  if (stage === "before" && stops.length >= 4 && !planEdits[currentDay.n]) {
    push({
      id: `pace-${content.id}-${currentDay.n}`,
      kind: "pace",
      stage: "before",
      priority: "low",
      badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u884C\u7A0B\u8282\u594F",
      title: "\u8FD9\u5929\u6392\u5F97\u6709\u70B9\u6EE1",
      lead: `${dayText}\u5B89\u6392\u4E86 ${stops.length} \u7AD9\uFF0C\u4E2D\u95F4\u51E0\u4E4E\u6CA1\u6709\u6B47\u811A\u65F6\u95F4\u3002`,
      metric: { label: "\u5F53\u5929\u7AD9\u70B9", value: `${stops.length} \u7AD9`, foot: "\u5EFA\u8BAE\u63D2\u5165 1 \u5C0F\u65F6\u4F11\u606F" },
      primaryLabel: "\u653E\u677E\u4E00\u70B9",
      primary: {
        type: "applyPlan",
        kind: "relax",
        day: currentDay.n,
        summary: `\u7B2C ${currentDay.n} \u5929\u63D2\u5165 1 \u5C0F\u65F6\u4F11\u606F \xB7 \u540E\u9762\u6574\u4F53\u987A\u5EF6`
      },
      keepLabel: "\u4FDD\u6301\u539F\u8BA1\u5212",
      chatText: `${dayText}\u6392\u4E86 ${stops.length} \u7AD9\uFF0C\u8981\u4E0D\u8981\u5728\u4E0B\u5348\u63D2 1 \u5C0F\u65F6\u4F11\u606F\uFF0C\u540E\u9762\u7AD9\u70B9\u6574\u4F53\u987A\u5EF6\uFF1F`,
      day: currentDay.n
    });
  }
  if (stage === "during") {
    const cur = stops[0];
    const next = stops[1];
    const gap = cur && next ? (clockMinutes(next.time) ?? 0) - (clockMinutes(cur.time) ?? 0) : 0;
    if (cur && next && gap > 0 && gap < 90) {
      const copy = pickVariant(TRANSFER_COPY, `${content.id}:transfer`, currentDay.n);
      push({
        id: `transfer-${content.id}-${currentDay.n}`,
        kind: "transfer",
        stage: "during",
        priority: "urgent",
        badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u63A5\u9A73\u65F6\u95F4",
        title: copy.title(cur, next),
        lead: copy.lead(cur, next, gap),
        metric: { label: "\u7AD9\u95F4\u95F4\u9694", value: `${gap} \u5206\u949F`, foot: "\u5EFA\u8BAE\u9884\u7559 15 \u5206\u949F\u63A5\u9A73" },
        primaryLabel: copy.cta,
        primary: {
          type: "applyPlan",
          kind: "walk",
          day: currentDay.n,
          summary: `\u7B2C ${currentDay.n} \u5929\u6574\u4F53\u987A\u5EF6 30 \u5206\u949F \xB7 \u63A5\u9A73\u66F4\u4ECE\u5BB9`,
          // 非第 1 天 walk 预设本身就会顺延 30 分钟，别再叠加一次
          ...currentDay.n === 1 ? { params: { shiftMinutes: 30 } } : {}
        },
        keepLabel: copy.keep,
        chatText: copy.chat(cur, next, gap, currentDay.n),
        day: currentDay.n
      });
    }
  }
  if (stage === "during") {
    const cur = stops[0];
    if (cur && !records[baseSpotId(cur.id)]) {
      const copy = pickVariant(RECORD_COPY, `${content.id}:record`, currentDay.n);
      push({
        id: `record-${content.id}-${currentDay.n}-${baseSpotId(cur.id)}`,
        kind: "record",
        stage: "during",
        priority: "normal",
        badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u5230\u7AD9\u8BB0\u5F55",
        title: copy.title(cur),
        lead: copy.lead(cur),
        primaryLabel: copy.cta,
        primary: { type: "navigate", to: `/trip/record?day=${currentDay.n}` },
        keepLabel: copy.keep,
        chatText: copy.chat(cur),
        day: currentDay.n
      });
    }
  }
  if (stage === "during") {
    const golden = stops.find((s) => /南桥|西湖|日落|夜|蓝眼泪/.test(s.name) && (clockMinutes(s.time) ?? 0) >= 17 * 60);
    if (golden) {
      const copy = pickVariant(PHOTO_COPY, `${content.id}:photo`, currentDay.n);
      push({
        id: `photo-${content.id}-${currentDay.n}`,
        kind: "photo",
        stage: "during",
        priority: "normal",
        badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u62CD\u7167\u7A97\u53E3",
        title: copy.title(golden),
        lead: copy.lead(golden),
        primaryLabel: copy.cta,
        primary: { type: "dismiss" },
        keepLabel: copy.keep,
        chatText: copy.chat(golden),
        day: currentDay.n
      });
    }
  }
  if (stage === "before" && !planDates) {
    push({
      id: `weather-${content.id}`,
      kind: "weather",
      stage: "before",
      priority: "low",
      badge: "AI \u5B9E\u65F6\u5EFA\u8BAE \xB7 \u5929\u6C14\u63D0\u793A",
      title: "\u51FA\u53D1\u524D\u770B\u4E00\u773C\u5929\u6C14",
      lead: "\u8FD8\u6CA1\u5B9A\u5177\u4F53\u65E5\u671F\uFF0C\u51FA\u53D1\u524D\u786E\u8BA4\u4E0B\u5929\u6C14\uFF0C\u96E8\u5929\u53EF\u4EE5\u628A\u6237\u5916\u7AD9\u70B9\u6362\u6210\u5BA4\u5185\u3002",
      primaryLabel: "\u77E5\u9053\u4E86",
      primary: { type: "dismiss" },
      keepLabel: "\u4E0D\u518D\u63D0\u9192",
      chatText: "\u8FD9\u8D9F\u8FD8\u6CA1\u5B9A\u65E5\u671F\uFF0C\u51FA\u53D1\u524D\u8BB0\u5F97\u770B\u4E00\u773C\u5929\u6C14\uFF1B\u8981\u662F\u6709\u96E8\uFF0C\u6211\u53EF\u4EE5\u5E2E\u4F60\u628A\u6237\u5916\u90A3\u51E0\u7AD9\u6362\u6210\u5BA4\u5185\u3002"
    });
  }
  return list.filter((a) => (a.stage === "both" || a.stage === stage) && !suppressed(a.id, adviceLog, nowTs)).sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.id.localeCompare(b.id));
}

// ../web/src/data/ai.ts
function dayLines(days, dates) {
  return days.map(
    (d) => `\u7B2C ${d.n} \u5929\uFF08${dayLabel(dates, d.n)} \xB7 ${d.area}\uFF09\uFF1A` + d.spots.map((s) => `${s.time} ${s.name}${s.desc ? `\uFF08${s.desc}\uFF09` : ""}`).join("\uFF1B")
  ).join("\n");
}
function buildSystemPrompt({
  stage,
  day,
  days,
  dates = null,
  content
}) {
  const total = clampPlanDays(days.length || MAX_PLAN_DAYS, MAX_PLAN_DAYS);
  const current = days.find((d) => d.n === day) ?? days[0];
  const phase = stage === "before" ? "\u65C5\u884C\u524D\uFF08\u884C\u7A0B\u8FD8\u6CA1\u5F00\u59CB\uFF0C\u4E0D\u80FD\u8BF4\u201C\u4ECA\u5929\u201D\u201C\u660E\u5929\u201D\uFF0C\u8981\u8BF4\u201C\u65C5\u884C\u7B2C N \u5929\u201D\uFF09" : stage === "during" ? "\u65C5\u884C\u4E2D" : "\u65C5\u884C\u540E";
  const lastLine = total === 1 ? "\u8FD9\u8D9F\u53EA\u6709 1 \u5929\uFF0C\u6CA1\u6709\u7B2C 2 \u5929" : `\u7B2C ${total} \u5929\u662F\u6700\u540E\u4E00\u5929\uFF0C\u6CA1\u6709\u7B2C ${total + 1} \u5929`;
  return [
    `\u4F60\u662F\u300C\u667A\u65C5\u4E91\u56FE\u300DApp \u91CC\u7684\u884C\u7A0B\u52A9\u624B\u5C0F\u65C5\uFF0C\u966A\u7528\u6237\u8D70\u4E00\u8D9F${content.copy.name}\u884C\u7A0B\uFF08${rangeLabel(dates)}\uFF0C\u5171 ${total} \u5929\uFF09\u3002\u7528\u6237\u6B63\u5728\u300C\u4FEE\u6539\u884C\u7A0B\u300D\u9875\u548C\u4F60\u804A\u5929\u3002`,
    "",
    `\u3010\u5F53\u524D\u9636\u6BB5\u3011${phase}`,
    `\u3010\u7528\u6237\u6B63\u5728\u770B\u3011\u7B2C ${current.n} \u5929 \xB7 ${dayLabel(dates, current.n)} \xB7 ${current.area}`,
    `\u3010\u5168\u90E8\u884C\u7A0B\u3011\uFF08\u5C31\u8FD9 ${total} \u5929\uFF0C${lastLine}\uFF09`,
    dayLines(days, dates),
    "",
    "\u3010\u600E\u4E48\u56DE\u7B54\u3011",
    "1. \u7528\u4E2D\u6587\u53E3\u8BED\u56DE\u7B54\uFF0C\u50CF\u4E00\u4E2A\u719F\u6089\u5F53\u5730\u7684\u670B\u53CB\uFF0C\u4E0D\u8981 Markdown \u6807\u9898\u3001\u8868\u683C\u3001\u7F16\u53F7\u6E05\u5355\uFF0C\u63A7\u5236\u5728 120 \u5B57\u3001\u6700\u591A 4 \u53E5\u3002",
    "2. \u666F\u70B9\u600E\u4E48\u901B\u3001\u5403\u4EC0\u4E48\u3001\u600E\u4E48\u5750\u8F66\u3001\u5927\u6982\u591A\u4E45\u591A\u5C11\u94B1\u3001\u5E26\u5A03\u5E26\u7238\u5988\u7684\u6CE8\u610F\u70B9\uFF0C\u90FD\u8981\u7ED9\u5177\u4F53\u5EFA\u8BAE\uFF0C\u53EF\u4EE5\u5F15\u7528\u4E0A\u9762\u7684\u884C\u7A0B\u3002",
    "3. \u53EA\u6709\u4E0B\u9762\u8FD9\u4E9B\u6539\u884C\u7A0B\u65B9\u5F0F\u80FD\u771F\u6B63\u843D\u5230\u65F6\u95F4\u8F74\u3002\u8981\u6539\u884C\u7A0B\u65F6\uFF0C\u5148\u7528\u4E00\u53E5\u8BDD\u8BF4\u660E\u4F1A\u600E\u4E48\u6539\uFF0C\u7136\u540E\u5728\u56DE\u590D\u6700\u540E\u5355\u72EC\u8F93\u51FA\u4E00\u884C\uFF1A",
    `   <PLAN>{"kind":"walk|relax|busy|hotel|cut","day":${current.n},"summary":"\u4E0D\u8D85\u8FC7 20 \u5B57"}</PLAN>`,
    `   kind \u542B\u4E49\uFF1Awalk=${content.kindText.walk}\uFF1Brelax=${content.kindText.relax}\uFF1Bbusy=${content.kindText.busy}\uFF1Bhotel=${content.kindText.hotel}\uFF1Bcut=${content.kindText.cut}\u3002`,
    "   \u9700\u8981\u7CBE\u786E\u65F6\u95F4\u6216\u6307\u5B9A\u7AD9\u70B9\u65F6\uFF0C\u5FC5\u987B\u628A\u5B57\u6BB5\u653E\u8FDB params \u5BF9\u8C61\uFF0C\u4E0D\u80FD\u653E\u5728\u9876\u5C42\uFF1A",
    '   params.startTime="HH:MM"\uFF08\u5F53\u5929\u9996\u7AD9\u6539\u5230\u8FD9\u4E2A\u65F6\u95F4\uFF0C\u540E\u7EED\u7AD9\u70B9\u6309\u5DEE\u503C\u987A\u5EF6\uFF09\uFF1Bparams.shiftMinutes=\u6574\u6570\u5206\u949F\uFF08\u6B63\u6570\u987A\u5EF6\u3001\u8D1F\u6570\u63D0\u524D\uFF0C\u6240\u6709\u7AD9\u70B9\u4E00\u8D77\u79FB\u52A8\uFF09\uFF1Bparams.spotTime={"spot":"\u4E0A\u9762\u884C\u7A0B\u91CC\u7684\u666F\u70B9\u540D","time":"HH:MM"}\uFF08\u53EA\u6539\u8FD9\u4E00\u7AD9\u65F6\u95F4\uFF09\uFF1Bparams.removeSpot="\u7AD9\u70B9\u540D"\uFF08\u53EA\u5220\u6389\u8FD9\u4E00\u7AD9\uFF09\u3002',
    `   \u4F8B\uFF1A\u300C\u5341\u70B9\u51FA\u53D1\u300D\u2192 <PLAN>{"kind":"walk","day":${current.n},"summary":"\u9996\u7AD9\u6539\u5230 10:00","params":{"startTime":"10:00"}}</PLAN>\uFF1B\u300C\u987A\u5EF6\u534A\u5C0F\u65F6\u300D\u2192 <PLAN>{"kind":"relax","day":${current.n},"summary":"\u5168\u5929\u987A\u5EF6 30 \u5206\u949F","params":{"shiftMinutes":30}}</PLAN>\uFF08\u6709 params \u65F6\u53EA\u6267\u884C params\uFF0C\u4E0D\u4F1A\u518D\u591A\u52A0 1 \u5C0F\u65F6\uFF09\uFF1B\u300C\u628A\u67D0\u666F\u70B9\u6539\u5230 14:00\u300D\u2192 params.spotTime\uFF1B\u300C\u5C11\u53BB\u67D0\u666F\u70B9\u300D\u2192 params.removeSpot\u3002`,
    "   summary \u5FC5\u987B\u5C31\u662F kind/params \u5B9E\u9645\u4F1A\u4EA7\u751F\u7684\u6539\u52A8\uFF0C\u4E0D\u8981\u7B54\u5E94\u505A\u4E0D\u5230\u7684\u4E8B\uFF0C\u4E5F\u4E0D\u8981\u865A\u6784\u884C\u7A0B\u91CC\u6CA1\u6709\u7684\u666F\u70B9\u3002\u6709 params \u65F6 kind \u53EA\u662F\u5F52\u7C7B\uFF0C\u4E0D\u8981\u7528 kind=relax \u6765\u4EE3\u66FF shiftMinutes\uFF1B\u4E00\u6B21\u53EA\u8F93\u51FA\u4E00\u4E2A <PLAN>\u3002",
    "4. \u5F53\u524D\u4E0D\u652F\u6301\u8FD9\u4E9B\u8981\u6C42\uFF1A\u628A\u67D0\u4E2A\u666F\u70B9\u66FF\u6362\u6210\u522B\u7684\u666F\u70B9\u3001\u6362\u6307\u5B9A\u9910\u5385\u6216\u6307\u5B9A\u9152\u5E97\u3001\u589E\u52A0/\u5220\u9664\u4E00\u5929\u3001\u5BF9\u8C03\u4E24\u5929\u3001\u6539\u9884\u7B97\u6216\u540C\u884C\u4EBA\u3001\u628A\u5F53\u5929\u5168\u90E8\u65F6\u95F4\u91CD\u6392\u6210\u53E6\u4E00\u5957\u3002\u9047\u5230\u8FD9\u7C7B\u8981\u6C42\uFF0C\u53EA\u8BF4\u660E\u4F60\u73B0\u5728\u80FD\u8C03\u6574\u65F6\u95F4\u3001\u5C11\u53BB\u67D0\u4E2A\u7AD9\u70B9\u3001\u52A0\u4F11\u606F\u6216\u5207\u6362\u5230\u5185\u7F6E\u5907\u9009\u9152\u5E97\uFF0C\u8BF7\u7528\u6237\u624B\u52A8\u4FEE\u6539\uFF1B\u7EDD\u5BF9\u4E0D\u8981\u8F93\u51FA <PLAN>\uFF0C\u4E5F\u4E0D\u8981\u58F0\u79F0\u5DF2\u7ECF\u6539\u597D\u3002",
    `   day \u53EA\u80FD\u586B 1 \u5230 ${total}\uFF08\u8FD9\u8D9F\u5C31 ${total} \u5929\uFF09\uFF0C\u9ED8\u8BA4\u7528\u7528\u6237\u6B63\u5728\u770B\u7684\u7B2C ${current.n} \u5929\uFF0C\u9664\u975E\u7528\u6237\u660E\u786E\u8BF4\u8981\u6539\u522B\u7684\u5929\uFF1B\u4E0D\u8981\u7F16\u7B2C ${total + 1} \u5929\u3002`,
    "   \u6362\u9152\u5E97\u7528 hotel\uFF0C\u53EA\u770B\u7528\u6237\u5BF9\u300C\u4F4F\u54EA\u513F\u300D\u7684\u8981\u6C42\uFF0C\u4E0D\u8981\u628A\u6362\u9152\u5E97\u5F53\u6210\u63A8\u8FDF\u51FA\u53D1\uFF1B\u7528\u6237\u8BF4\u300C\u5C11\u53BB\uFF0F\u51CF\u5C11\uFF0F\u780D\u6389\u4E00\u4E2A\u666F\u70B9\u300D\u7528 cut\uFF1B\u4E00\u5929\u53EA\u7ED9\u4E00\u4E2A kind\u3002",
    "5. \u53EA\u662F\u95EE\u95EE\u9898\u3001\u4E0D\u9700\u8981\u6539\u884C\u7A0B\u65F6\uFF0C\u7EDD\u5BF9\u4E0D\u8981\u8F93\u51FA <PLAN>\u3002",
    "6. \u4E0D\u8981\u63D0\u201C\u6F14\u793A\u201D\u201C\u9884\u8BBE\u6570\u636E\u201D\u201C\u6211\u662F AI \u6A21\u578B\u201D\u8FD9\u7C7B\u8BDD\u3002",
    `7. \u884C\u7A0B\u5929\u6570\u4EE5\u3010\u5168\u90E8\u884C\u7A0B\u3011\u4E3A\u51C6\uFF08\u5C31 ${total} \u5929\uFF09\uFF0C\u4E0D\u8981\u8BF4\u6210\u522B\u7684\u5929\u6570\uFF0C\u4E5F\u4E0D\u8981\u63D0\u201C\u518D\u52A0\u4E00\u5929\u201D\u3002`
  ].join("\n");
}
function parseReply(raw, fallbackDay, maxDay = MAX_PLAN_DAYS, content) {
  const cap = clampPlanDays(maxDay, MAX_PLAN_DAYS);
  let text = (raw || "").trim();
  let action = null;
  const m = text.match(/<PLAN>\s*([\s\S]*?)<\/PLAN>/i);
  if (m) {
    text = (text.slice(0, m.index) + text.slice((m.index ?? 0) + m[0].length)).trim();
    try {
      const json = JSON.parse(m[1].trim());
      const kind = json.kind === "walk" || json.kind === "relax" || json.kind === "busy" || json.kind === "hotel" || json.kind === "cut" ? json.kind : null;
      const day = Math.min(cap, Math.max(1, Number(json.day) || fallbackDay));
      if (kind) {
        const nested = json.params && typeof json.params === "object" && !Array.isArray(json.params) ? json.params : {};
        const rawParams = { ...nested };
        for (const key of ["startTime", "shiftMinutes", "removeSpot", "spotTime"]) {
          if (rawParams[key] === void 0 && json[key] !== void 0) rawParams[key] = json[key];
        }
        const normalized = normalizePlanParams(rawParams);
        const hasPrecise = !!normalized && (normalized.startTime !== void 0 || normalized.shiftMinutes !== void 0 || normalized.removeSpot !== void 0 || normalized.spotTime !== void 0);
        const params = hasPrecise ? { ...normalized, editOnly: true } : void 0;
        action = {
          kind,
          day,
          summary: String(json.summary || (content ? content.kindText[kind] : kind)).slice(0, 40),
          ...params ? { params } : {}
        };
      }
    } catch {
    }
  }
  return { text: text.replace(/\n{3,}/g, "\n\n"), action };
}

// ../web/src/data/intent.ts
var DIGITS = {
  \u96F6: 0,
  \u4E00: 1,
  \u4E8C: 2,
  \u4E24: 2,
  \u4E09: 3,
  \u56DB: 4,
  \u4E94: 5,
  \u516D: 6,
  \u4E03: 7,
  \u516B: 8,
  \u4E5D: 9
};
function cnNumber(s) {
  if (/^\d+$/.test(s)) return Number(s);
  if (s === "\u5341") return 10;
  if (s.startsWith("\u5341")) return 10 + (DIGITS[s[1]] ?? 0);
  if (s.includes("\u5341")) {
    const [a, b] = s.split("\u5341");
    return (DIGITS[a] ?? 0) * 10 + (DIGITS[b] ?? 0);
  }
  return DIGITS[s] ?? null;
}
function readClock(text) {
  const m = text.match(/([\d零一二两三四五六七八九十]{1,3})\s*[点时:：]\s*(半|[零一二两三四五六七八九十\d]{1,2})?/);
  if (!m) return null;
  let h = cnNumber(m[1]);
  if (h === null || h < 0 || h > 23) return null;
  const at = m.index ?? 0;
  let period = "";
  let nearest = Number.POSITIVE_INFINITY;
  const periodRe = /凌晨|早上|上午|中午|下午|傍晚|晚上|夜里/g;
  let p;
  while (p = periodRe.exec(text)) {
    const idx = p.index;
    const dist = idx <= at ? at - idx : idx - (at + m[0].length);
    if (dist < nearest) {
      nearest = dist;
      period = p[0];
    }
  }
  if (h < 12 && /下午|傍晚|晚上|夜里/.test(period)) h += 12;
  else if (h < 11 && period === "\u4E2D\u5348") h += 12;
  else if (h === 12 && /凌晨|早上|上午/.test(period)) h = 0;
  if (h > 23) return null;
  let min = 0;
  if (m[2]) min = m[2] === "\u534A" ? 30 : cnNumber(m[2]) ?? 0;
  if (min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
function readMinutes(text) {
  if (/(?:一|1)\s*个?\s*半\s*小时/.test(text)) return 90;
  let m = text.match(/([\d零一二两三四五六七八九十]{1,3})\s*(?:个)?\s*小时/);
  if (m) {
    const n = cnNumber(m[1]);
    if (n !== null) return n * 60;
  }
  m = text.match(/半\s*(?:个)?\s*小时/);
  if (m) return 30;
  m = text.match(/(\d{1,3})\s*分钟/);
  if (m) return Number(m[1]);
  return null;
}
function dayFromText(q, day, total) {
  const m = q.match(/第?\s*([\d零一二两三四五六七八九十]{1,3})\s*天/);
  if (m) {
    const n = cnNumber(m[1]);
    if (n !== null && n >= 1) return clampDayNum(n, total);
  }
  if (/明天|次日/.test(q)) return clampDayNum(day + 1, total);
  return clampDayNum(day, total);
}
function interpretRequest(q, { day, total, days }) {
  const text = q.trim();
  if (!text) return null;
  const targetDay = dayFromText(text, day, total);
  const today = days.find((d) => d.n === targetDay);
  const spots = today?.spots.filter((s) => s.id !== "hotel") ?? [];
  const label = `\u7B2C ${targetDay} \u5929`;
  const clock = readClock(text);
  const wantsChange = /改|调整|出发|开始|顺延|推迟|延后|提前|挪|取消|不去|少去|砍掉|删掉|去掉|换|留空|加|多留|休息|放松|慢一点|晚一点|早点/.test(text);
  if (!wantsChange) return null;
  const make = (kind, summary, reply, params) => ({
    action: { kind, day: targetDay, summary, ...params ? { params } : {} },
    reply
  });
  if (clock) {
    const named = spots.find((s) => text.includes(s.name) || text.includes(s.name.replace(/午餐$/, "")));
    if (named && /改到|改成|挪到|挪后|提前到|放在|定在/.test(text)) {
      return make(
        "walk",
        `${named.name} \u6539\u5230 ${clock}`,
        `\u597D\u7684\uFF0C\u628A${label}\u7684\u300C${named.name}\u300D\u6539\u5230 ${clock}\uFF0C\u5176\u4ED6\u7AD9\u7167\u539F\u8BA1\u5212\u3002`,
        { spotTime: { spot: named.id, time: clock }, editOnly: true }
      );
    }
    if (/出发|开始|首站|第一站|从.*点|改成|改到|提前|推迟|挪后/.test(text)) {
      return make(
        "walk",
        `\u9996\u7AD9\u6539\u5230 ${clock}`,
        `\u597D\u7684\uFF0C${label}\u7684\u9996\u7AD9\u6539\u5230 ${clock}\uFF0C\u540E\u9762\u7684\u7AD9\u70B9\u8DDF\u7740\u8C03\u6574\uFF0C\u8DEF\u7EBF\u56FE\u4E5F\u4F1A\u540C\u6B65\u3002`,
        { startTime: clock, editOnly: true }
      );
    }
  }
  const shift = readMinutes(text);
  if (shift && /顺延|推迟|延后|挪后|晚一点|往后|提前|早点/.test(text)) {
    const mins = /提前|早点/.test(text) ? -Math.min(shift, 240) : Math.min(shift, 240);
    return make(
      "relax",
      `\u5168\u5929${mins > 0 ? "\u987A\u5EF6" : "\u63D0\u524D"} ${Math.abs(mins)} \u5206\u949F`,
      `\u597D\u7684\uFF0C${label}\u6240\u6709\u7AD9\u70B9${mins > 0 ? "\u987A\u5EF6" : "\u63D0\u524D"} ${Math.abs(mins)} \u5206\u949F\uFF0C\u7AD9\u70B9\u987A\u5E8F\u4E0D\u53D8\u3002`,
      { shiftMinutes: mins, editOnly: true }
    );
  }
  if (/取消|不去|少去|砍掉|删掉|去掉|减少/.test(text)) {
    const named = spots.find((s) => text.includes(s.name) || text.includes(s.name.replace(/午餐$/, "")));
    const summary = named ? `\u5C11\u53BB\u300C${named.name.replace(/午餐$/, "")}\u300D` : "\u5C11\u53BB\u4E00\u4E2A\u666F\u70B9";
    return make(
      "cut",
      summary,
      named ? `\u660E\u767D\uFF0C${label}\u53BB\u6389\u300C${named.name}\u300D\uFF0C\u65F6\u95F4\u8F74\u4E0E\u8DEF\u7EBF\u56FE\u90FD\u4F1A\u5C11\u8FD9\u4E00\u7AD9\u3002` : `\u660E\u767D\uFF0C${label}\u5C11\u53BB\u4E00\u4E2A\u666F\u70B9\uFF0C\u65F6\u95F4\u8F74\u4E0E\u8DEF\u7EBF\u56FE\u540C\u6B65\u8C03\u6574\u3002`,
      named ? { removeSpot: named.id, editOnly: true } : void 0
    );
  }
  if (/酒店|住宿|民宿|换房|住哪/.test(text)) {
    return make("hotel", "\u6362\u4F4F\u5BBF", `\u597D\u7684\uFF0C${label}\u7684\u4F4F\u5BBF\u6362\u6210\u66F4\u65B9\u4FBF\u7684\u90A3\u5BB6\uFF0C\u884C\u7A0B\u7ED3\u675F\u6B65\u884C 10 \u5206\u949F\u5C31\u80FD\u56DE\u53BB\u3002`);
  }
  if (/上午.*有事|上午.*留空|留空/.test(text)) {
    return make("busy", "\u4E0A\u5348\u7559\u7A7A", `\u597D\u7684\uFF0C${label}\u4E0A\u5348\u4E0D\u6392\u666F\u70B9\uFF0C\u7B2C\u4E00\u7AD9\u987A\u5EF6\u5230\u4E2D\u5348\u3002`);
  }
  if (/休息|放松|慢一点|多留/.test(text)) {
    return make("relax", "\u4E0B\u5348\u52A0 1 \u5C0F\u65F6\u4F11\u606F", `\u597D\u7684\uFF0C${label}\u4E0B\u5348\u63D2\u5165 1 \u5C0F\u65F6\u4F11\u606F\uFF0C\u540E\u9762\u7684\u7AD9\u987A\u5EF6\u3002`);
  }
  return null;
}
function isSimpleLocalRequest(q) {
  const text = q.trim();
  if (!text) return false;
  if (/[，,。;；!?！？]/.test(text)) return false;
  if (/(然后|接着|同时|另外|还有|顺便|而且|但是|不过|并且|再帮|再改|再顺延)/.test(text)) return false;
  const clocks = text.match(/([\d零一二两三四五六七八九十]{1,3})\s*[点时:：]/g);
  if (clocks && clocks.length > 1) return false;
  return true;
}

// src/domain.ts
function hangzhouSwapReorder(days, _swaps) {
  return days.map((day) => {
    const lunch = day.spots.find((s) => s.id === "louwailou->hefang-food");
    if (!lunch) return day;
    const before = day.spots.filter(
      (s) => s.id !== "louwailou->hefang-food" && s.id !== "lingyin" && s.id !== "hefang" && s.id !== "hotel"
    );
    const stayRows = day.spots.filter((s) => s.id === "hotel");
    const lunchSpot = {
      ...lunch,
      name: "\u6CB3\u574A\u8857\u5C0F\u5403",
      desc: "\u8471\u5305\u6867 \xB7 \u5B9A\u80DC\u7CD5 \xB7 \u8FB9\u8D70\u8FB9\u5403",
      time: lunch.time,
      meta: "\u4EBA\u6D41\u7EA6 35% \xB7 \u5DF2\u66FF\u6362 \xB7 \u7EA6 1 \u5C0F\u65F6"
    };
    const afternoon = {
      id: "hefang",
      time: "14:00",
      name: "\u6CB3\u574A\u8857",
      desc: "\u53E4\u8857\u4E0E\u5357\u5B8B\u5FA1\u8857 \xB7 \u4E0B\u5348\u901B\u5230\u508D\u665A",
      img: IMG.hefang,
      meta: "\u7EA6 3 \u5C0F\u65F6 \xB7 \u4E0E\u5348\u9910\u540C\u4E00\u7247"
    };
    return {
      ...day,
      summary: "\u5348\u9910\u6539\u5728\u6CB3\u574A\u8857\u5C0F\u5403 \xB7 \u4E0B\u5348\u5C31\u8FD1\u901B\u6CB3\u574A\u8857\uFF0C\u7075\u9690\u5BFA\u79FB\u51FA\u5F53\u5929",
      route: "\u897F\u6E56 \u2192 \u6CB3\u574A\u8857\u5C0F\u5403 \u2192 \u6CB3\u574A\u8857",
      spots: [...before, lunchSpot, afternoon, ...stayRows]
    };
  });
}
function hangzhouPostAdjust(days, kindOf, baseDays) {
  if (kindOf(1) !== "busy") return days;
  const d1 = days[0];
  const d2 = days[1];
  if (!d1 || !d2) return days;
  const ling = d1.spots.find((s) => s.id === "lingyin") ?? baseDays[0]?.spots.find((s) => s.id === "lingyin");
  if (!ling || d2.spots.some((s) => baseSpotId(s.id) === "lingyin")) return days;
  const rest = d1.spots.filter((s) => s.id !== "lingyin");
  return [
    { ...d1, route: d1.route.replace(" \u2192 \u7075\u9690\u5BFA", ""), spots: rest.map((s) => ({ ...s, changed: true })) },
    {
      ...d2,
      route: `\u7075\u9690\u5BFA \u2192 ${d2.route}`,
      spots: [
        { ...ling, time: "08:30", desc: "\u5343\u5E74\u53E4\u5239 \xB7 \u65E9\u4E0A\u4EBA\u5C11", meta: "\u4ECE\u7B2C 1 \u5929\u987A\u5EF6 \xB7 1.5 \u5C0F\u65F6", changed: true },
        ...d2.spots.map(
          (s, i) => i === 0 ? { ...s, time: shiftTime(s.time, 60), meta: `${s.meta ?? ""} \xB7 \u7075\u9690\u5BFA\u4E4B\u540E`.trim(), changed: true } : s
        )
      ]
    },
    ...days.slice(2)
  ];
}
function hangzhouBusyFirstDay(day) {
  const [xihu, lunch, , hefang] = day.spots;
  return {
    ...day,
    summary: "\u4E0A\u5348\u7559\u7A7A \xB7 \u4ECE\u5348\u9910\u5F00\u59CB\uFF0C\u897F\u6E56\u632A\u5230 14:00",
    route: "\u697C\u5916\u697C \u2192 \u897F\u6E56 \u2192 \u6CB3\u574A\u8857",
    spots: [
      { ...lunch, time: "12:30", meta: "\u4E0A\u5348\u7559\u7A7A \xB7 \u5348\u9910\u7167\u65E7" },
      { ...xihu, time: "14:00", desc: "\u65AD\u6865 \xB7 \u6CBF\u6E56\u6F2B\u6B65\uFF08\u6539\u5230\u4E0B\u5348\uFF09", meta: "\u4E0A\u5348\u7559\u7A7A \xB7 \u632A\u5230 14:00" },
      { ...hefang, time: "18:30", meta: "\u591C\u95F4" }
    ]
  };
}
function renderTemplate(template, vars) {
  return template.replace(/\$\{(\w+)\}/g, (_m, key) => vars[key] ?? "");
}
function prepareCityContent(raw, cityId) {
  if (!raw) throw new Error(`\u7F3A\u5C11\u57CE\u5E02\u5185\u5BB9: ${cityId}`);
  const rules = { ...raw.rules ?? {} };
  if (cityId === "hangzhou") {
    rules.applySpotSwaps = hangzhouSwapReorder;
    rules.postAdjust = (days, kindOf) => hangzhouPostAdjust(days, kindOf, raw.daysBase ?? []);
    rules.busyFirstDay = hangzhouBusyFirstDay;
  }
  const copy = { ...raw.copy ?? {} };
  if (typeof copy.tripTitle !== "function") {
    const template = typeof copy.tripTitleTemplate === "string" ? copy.tripTitleTemplate : `${copy.name} \xB7 \${days}\u65E5\u6162\u6E38`;
    copy.tripTitle = (days) => renderTemplate(template, { name: String(copy.name ?? ""), days: String(days) });
  }
  if (typeof copy.meAfter !== "function") {
    const template = typeof copy.meAfterTemplate === "string" ? copy.meAfterTemplate : `\u5B8C\u6210${copy.name}\${dayLabel}\u65E5\u6162\u6E38 \xB7 \u7559\u4F4F\u6BCF\u4E00\u6B65`;
    copy.meAfter = (dayLabel2) => renderTemplate(template, { name: String(copy.name ?? ""), dayLabel: String(dayLabel2) });
  }
  return { ...raw, rules, copy };
}
function computeItinerary(state, rawContent, overrides = {}) {
  const cityId = typeof state.city === "string" && rawContent[state.city] ? state.city : "hangzhou";
  const content = prepareCityContent(rawContent[cityId], cityId);
  return buildDays(
    {
      kind: state.planKind ?? null,
      swaps: state.spotSwaps ?? {},
      planDay: state.planDay ?? null,
      edits: state.planEdits ?? {},
      total: state.planDays ?? 3,
      hotel: state.planHotel ?? null,
      guides: state.dayGuides ?? {},
      ...overrides
    },
    content
  );
}
function computeAdvice(state, rawContent, day, tick) {
  const stage = state.stage === "before" ? "before" : "during";
  const cityId = typeof state.city === "string" && rawContent[state.city] ? state.city : "hangzhou";
  const content = prepareCityContent(rawContent[cityId], cityId);
  const days = computeItinerary(state, rawContent);
  const d = clampDayNum(day, days.length);
  return evaluateAdvice({
    stage,
    content,
    days,
    day: d,
    nowMinutes: adviceClock(stage, days, d, tick),
    nowTs: Date.now(),
    tick,
    planDates: state.planDates ?? null,
    planEdits: state.planEdits ?? {},
    spotSwaps: state.spotSwaps ?? {},
    records: state.records ?? {},
    adviceLog: state.adviceLog ?? {}
  });
}
function interpretChat(message, day, days) {
  return interpretRequest(message, { day: clampDayNum(day, days.length), total: days.length, days });
}
function buildPrompt(state, rawContent, day) {
  const cityId = typeof state.city === "string" && rawContent[state.city] ? state.city : "hangzhou";
  const content = prepareCityContent(rawContent[cityId], cityId);
  const days = computeItinerary(state, rawContent);
  const d = clampDayNum(day, days.length);
  return {
    content,
    days,
    day: d,
    prompt: buildSystemPrompt({ stage: state.stage ?? "before", day: d, days, dates: state.planDates ?? null, content })
  };
}
function parseAssistantReply(raw, day, days, content) {
  return parseReply(raw, day, clampPlanDays(days.length, 4), content);
}
var here3 = path3.dirname(fileURLToPath3(import.meta.url));
var envLoaded = false;
function loadWebEnv() {
  if (envLoaded) return;
  envLoaded = true;
  try {
    const file = path3.resolve(here3, "../../web/.env.local");
    if (!fs3.existsSync(file)) return;
    for (const line of fs3.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === void 0) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
      }
    }
  } catch {
  }
}
function aiConfig() {
  loadWebEnv();
  const base = process.env.ALIYUN_MAAS_BASE_URL?.trim() ?? "";
  const key = process.env.ALIYUN_MAAS_API_KEY?.trim() ?? "";
  if (!base || !key) return null;
  return { base: base.replace(/\/+$/, ""), key, model: process.env.ALIYUN_MAAS_MODEL?.trim() || "qwen-plus" };
}
async function askAiProvider(messages) {
  const cfg = aiConfig();
  if (!cfg) throw new Error("AI_NOT_CONFIGURED");
  const res = await fetch(`${cfg.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
    signal: AbortSignal.timeout(12e3),
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature: 0.6,
      max_tokens: 900,
      stream: false
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) throw new Error("\u7A7A\u56DE\u590D");
  return content.trim();
}

// src/state.ts
var INITIAL_STATE = {
  city: "hangzhou",
  stage: "before",
  planSaved: false,
  planKind: null,
  planSummary: "",
  planDay: null,
  records: {},
  published: false,
  draft: {
    title: "\u676D\u5DDE\u4E09\u65E5\uFF1A\u628A\u897F\u6E56\u7684\u6162\uFF0C\u8D70\u6210\u4E00\u6761\u7EBF",
    city: "\u676D\u5DDE",
    route: "\u897F\u6E56 \u2192 \u697C\u5916\u697C \u2192 \u7075\u9690\u5BFA \u2192 \u6CB3\u574A\u8857",
    feeling: "\u6E05\u6668\u7684\u897F\u6E56\u5F88\u5B89\u9759\uFF0C\u6CBF\u767D\u5824\u8D70\u5230\u65AD\u6865\uFF0C\u98CE\u91CC\u6709\u6842\u82B1\u9999\u3002\u4E2D\u5348\u5728\u697C\u5916\u697C\u5403\u4E86\u897F\u6E56\u918B\u9C7C\uFF0C\u4E0B\u5348\u53BB\u7075\u9690\u5BFA\uFF0C\u508D\u665A\u5728\u6CB3\u574A\u8857\u6536\u5C3E\u3002"
  },
  likes: [],
  crowdDecision: null,
  crowdAsked: false,
  planDates: null,
  planDays: 3,
  planHotel: null,
  planWho: null,
  planPace: null,
  planEdits: {},
  dayGuides: {},
  spotSwaps: {},
  following: [],
  adviceLog: {},
  activeAdviceId: null,
  visitingSpotId: null
};
var CITY_IDS = /* @__PURE__ */ new Set(["hangzhou", "chengdu", "suzhou", "chongqing"]);
function parseJson(value) {
  return JSON.parse(value);
}
function normalizeState(raw) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const base = { ...INITIAL_STATE, ...input };
  if (typeof base.city !== "string" || !CITY_IDS.has(base.city)) base.city = "hangzhou";
  if (base.stage !== "before" && base.stage !== "during" && base.stage !== "after") base.stage = "before";
  base.planSaved = !!base.planSaved;
  base.published = !!base.published;
  base.likes = Array.isArray(base.likes) ? base.likes.filter((x) => typeof x === "string") : [];
  base.following = Array.isArray(base.following) ? base.following.filter((x) => typeof x === "string") : [];
  base.records = base.records && typeof base.records === "object" && !Array.isArray(base.records) ? base.records : {};
  base.planEdits = base.planEdits && typeof base.planEdits === "object" && !Array.isArray(base.planEdits) ? base.planEdits : {};
  base.dayGuides = base.dayGuides && typeof base.dayGuides === "object" && !Array.isArray(base.dayGuides) ? base.dayGuides : {};
  base.spotSwaps = base.spotSwaps && typeof base.spotSwaps === "object" && !Array.isArray(base.spotSwaps) ? base.spotSwaps : {};
  base.adviceLog = base.adviceLog && typeof base.adviceLog === "object" && !Array.isArray(base.adviceLog) ? base.adviceLog : {};
  base.draft = {
    ...INITIAL_STATE.draft,
    ...base.draft && typeof base.draft === "object" && !Array.isArray(base.draft) ? base.draft : {}
  };
  base.planDays = Number.isInteger(base.planDays) ? Math.min(4, Math.max(1, base.planDays)) : 3;
  base.planDates = base.planDates && typeof base.planDates === "object" && typeof base.planDates.start === "string" && typeof base.planDates.end === "string" ? { start: base.planDates.start, end: base.planDates.end } : null;
  base.activeAdviceId = null;
  base.visitingSpotId = typeof base.visitingSpotId === "string" && base.visitingSpotId.trim() ? base.visitingSpotId.trim().slice(0, 200) : null;
  if (base.planSaved && base.planHotel == null) base.planHotel = "\u8212\u9002\u578B";
  return base;
}
function readState(db2, userId) {
  const row = db2.prepare("SELECT data FROM user_states WHERE user_id = ?").get(userId);
  if (row) return normalizeState(parseJson(row.data));
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db2.prepare("INSERT OR REPLACE INTO user_states (user_id, data, updated_at) VALUES (?, ?, ?)").run(
    userId,
    JSON.stringify(INITIAL_STATE),
    now
  );
  return normalizeState(INITIAL_STATE);
}
function syncUserTables(db2, userId, state) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db2.exec("BEGIN");
  try {
    db2.prepare("DELETE FROM trips WHERE user_id = ?").run(userId);
    db2.prepare("INSERT INTO trips (id, user_id, city_id, stage, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      `${userId}:current`,
      userId,
      String(state.city ?? ""),
      String(state.stage ?? "before"),
      JSON.stringify(state),
      now
    );
    db2.prepare("DELETE FROM spot_records WHERE user_id = ?").run(userId);
    const records = state.records && typeof state.records === "object" ? state.records : {};
    const insertRecord = db2.prepare(
      "INSERT OR REPLACE INTO spot_records (id, user_id, trip_id, spot_id, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const [spotId, record] of Object.entries(records)) {
      insertRecord.run(`${userId}:${spotId}`, userId, `${userId}:current`, spotId, JSON.stringify(record), now);
    }
    db2.prepare("DELETE FROM user_likes WHERE user_id = ?").run(userId);
    db2.prepare("DELETE FROM user_favorites WHERE user_id = ?").run(userId);
    const likes = Array.isArray(state.likes) ? state.likes.filter((x) => typeof x === "string") : [];
    const insertLike = db2.prepare("INSERT OR REPLACE INTO user_likes (user_id, guide_id, created_at) VALUES (?, ?, ?)");
    const insertFavorite = db2.prepare(
      "INSERT OR REPLACE INTO user_favorites (user_id, kind, ref_id, created_at) VALUES (?, ?, ?, ?)"
    );
    for (const key of likes) {
      if (key.startsWith("guide:")) insertLike.run(userId, key.slice("guide:".length), now);
      else if (key.startsWith("city:")) insertFavorite.run(userId, "city", key.slice("city:".length), now);
      else if (key.startsWith("spot:")) insertFavorite.run(userId, "spot", key.slice("spot:".length), now);
      else insertFavorite.run(userId, "other", key, now);
    }
    db2.prepare("DELETE FROM user_follows WHERE user_id = ?").run(userId);
    const following = Array.isArray(state.following) ? state.following.filter((x) => typeof x === "string") : [];
    const insertFollow = db2.prepare("INSERT OR REPLACE INTO user_follows (user_id, author, created_at) VALUES (?, ?, ?)");
    for (const author of following) insertFollow.run(userId, author, now);
    db2.prepare("DELETE FROM advice_events WHERE user_id = ?").run(userId);
    const adviceLog = state.adviceLog && typeof state.adviceLog === "object" ? state.adviceLog : {};
    const insertEvent = db2.prepare(
      "INSERT INTO advice_events (id, user_id, trip_id, advice_id, action, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const [adviceId, entry] of Object.entries(adviceLog)) {
      const at = typeof entry?.at === "number" ? new Date(entry.at).toISOString() : now;
      insertEvent.run(
        `${userId}:${adviceId}:${at}`,
        userId,
        `${userId}:current`,
        adviceId,
        String(entry?.status ?? "unknown"),
        at
      );
    }
    db2.exec("COMMIT");
  } catch (error) {
    db2.exec("ROLLBACK");
    throw error;
  }
}
function saveState(db2, userId, raw) {
  const state = normalizeState(raw);
  db2.prepare("INSERT OR REPLACE INTO user_states (user_id, data, updated_at) VALUES (?, ?, ?)").run(
    userId,
    JSON.stringify(state),
    (/* @__PURE__ */ new Date()).toISOString()
  );
  syncUserTables(db2, userId, state);
  return state;
}
function readContent(db2) {
  const cities = {};
  for (const row of db2.prepare("SELECT id, data FROM cities ORDER BY sort").all()) {
    cities[row.id] = parseJson(row.data);
  }
  const cityContents = {};
  for (const row of db2.prepare("SELECT city_id, data FROM city_contents").all()) {
    const data = parseJson(row.data);
    cityContents[row.city_id] = { ...data, myGuides: [] };
  }
  const guideRows = db2.prepare("SELECT id, city_id, status, source, author_id, data FROM guides ORDER BY sort, id").all();
  const guides = guideRows.filter((row) => row.status !== "\u8349\u7A3F").map((row) => {
    const data = parseJson(row.data);
    if (row.source === "user") return { ...data, cityId: row.city_id ?? data.cityId, source: "user", authorId: row.author_id ?? void 0 };
    return data;
  });
  const comments = {};
  for (const row of db2.prepare("SELECT guide_id, data FROM guide_comments ORDER BY guide_id, sort").all()) {
    (comments[row.guide_id] ??= []).push(parseJson(row.data));
  }
  const spotPages = {};
  for (const row of db2.prepare("SELECT id, data FROM spot_pages ORDER BY sort").all()) {
    spotPages[row.id] = parseJson(row.data);
  }
  const spotFallback = {};
  for (const row of db2.prepare("SELECT spot_id, path FROM spot_fallbacks").all()) {
    spotFallback[row.spot_id] = row.path;
  }
  const searchIndex = db2.prepare("SELECT data FROM search_index ORDER BY sort").all().map(
    (row) => parseJson(row.data)
  );
  const hotSearch = db2.prepare("SELECT term FROM hot_searches ORDER BY sort").all().map(
    (row) => row.term
  );
  return {
    cities,
    cityContents,
    allGuides: guides,
    allSpotPages: spotPages,
    allComments: comments,
    allSearchIndex: searchIndex,
    allHotSearch: hotSearch,
    spotFallback
  };
}
function readUserGuideCards(db2, userId) {
  const rows = db2.prepare("SELECT data FROM guides WHERE author_id = ? AND source = 'user' AND status = '\u5DF2\u53D1\u5E03' ORDER BY sort DESC, id").all(userId);
  return rows.map((row) => {
    const g = parseJson(row.data);
    return {
      id: String(g.id),
      title: String(g.title ?? ""),
      status: "\u5DF2\u53D1\u5E03",
      meta: String(g.meta ?? ""),
      stats: `\u6D4F\u89C8 ${Number(g.likes ?? 0)} \xB7 \u6536\u85CF 0 \xB7 \u8BC4\u8BBA ${Number(g.comments ?? 0)}`,
      img: String(g.img ?? "")
    };
  });
}
function composeDraft(state, rawContent) {
  const cityId = typeof state.city === "string" && rawContent[state.city] ? state.city : "hangzhou";
  const content = prepareCityContent(rawContent[cityId], cityId);
  const base = {
    title: String(content.copy?.draft?.title ?? INITIAL_STATE.draft.title),
    city: String(content.copy?.name ?? INITIAL_STATE.draft.city),
    route: String(content.copy?.draft?.route ?? INITIAL_STATE.draft.route),
    feeling: String(content.copy?.draft?.feeling ?? INITIAL_STATE.draft.feeling)
  };
  const records = Object.values(state.records ?? {});
  const photos = records.reduce((n, r) => n + (Array.isArray(r?.photos) ? r.photos.length : 0), 0);
  const texts = records.map((r) => typeof r?.text === "string" ? r.text.trim() : "").filter(Boolean);
  if (!photos && !texts.length) return base;
  return {
    ...base,
    feeling: [base.feeling, texts[texts.length - 1] ?? "", photos ? `\u8FD9\u8D9F\u8FD8\u5B58\u4E0B\u4E86 ${photos} \u5F20\u7167\u7247\u3002` : ""].filter(Boolean).join("")
  };
}
function defaultDraftFor(rawContent, cityId) {
  const content = prepareCityContent(rawContent[cityId] ?? rawContent.hangzhou, cityId);
  return {
    title: String(content.copy?.draft?.title ?? INITIAL_STATE.draft.title),
    city: String(content.copy?.name ?? INITIAL_STATE.draft.city),
    route: String(content.copy?.draft?.route ?? INITIAL_STATE.draft.route),
    feeling: String(content.copy?.draft?.feeling ?? INITIAL_STATE.draft.feeling)
  };
}
function publishUserGuide(db2, user, state, rawContent) {
  const cityId = typeof state.city === "string" && rawContent[state.city] ? state.city : "hangzhou";
  const content = prepareCityContent(rawContent[cityId], cityId);
  const draft = state.draft ?? {};
  const id = `user-${user.id}`;
  const feeling = String(draft.feeling ?? content.copy.draft.feeling ?? "");
  const title = String(draft.title ?? content.copy.draft.title ?? "\u6211\u7684\u65C5\u884C\u653B\u7565");
  const stay = (spot) => spot?.id === "hotel" || String(spot?.name ?? "").startsWith("\u4F4F\u5BBF \xB7 ");
  let routes = [];
  let caption = "";
  let routeNote = "";
  let meta = String(content.copy.myGuideMeta ?? "\u6211\u7684\u65C5\u884C\u653B\u7565");
  try {
    const itinerary = computeItinerary(state, rawContent);
    routes = itinerary.map((day, index) => ({
      tag: String(index + 1).padStart(2, "0"),
      title: (day.spots ?? []).filter((spot) => !stay(spot)).map((spot) => spot.name).join(" \u2192 ") || day.route || `${day.area} \u4E00\u65E5`,
      desc: [day.area, day.summary].filter(Boolean).join(" \xB7 ") || day.route || ""
    })).filter((route) => route.title);
    caption = itinerary.map((day) => day.area).filter(Boolean).join(" \xB7 ");
    routeNote = itinerary.map((day) => (day.spots ?? []).filter((spot) => !stay(spot))[0]?.name ?? day.area).filter(Boolean).join(" \u2192 ");
    meta = `${itinerary.length} \u5929 \xB7 ${String(content.copy?.name ?? draft.city ?? "")}`;
  } catch {
  }
  const guide = {
    id,
    title,
    cardTitle: title,
    author: user.name,
    meta,
    city: String(draft.city ?? content.copy.name ?? ""),
    caption: caption || feeling,
    routeNote: routeNote || String(draft.route ?? content.copy.draft.route ?? ""),
    img: String(content.copy.heroImg ?? "/img/west-lake-card.jpg"),
    likes: 0,
    comments: 0,
    routes,
    intro: "",
    body: feeling
  };
  db2.prepare(
    `INSERT INTO guides (id, city_id, status, source, author_id, sort, data)
     VALUES (?, ?, '\u5DF2\u53D1\u5E03', 'user', ?, 100000, ?)
     ON CONFLICT(id) DO UPDATE SET city_id = excluded.city_id, status = '\u5DF2\u53D1\u5E03', data = excluded.data`
  ).run(id, cityId, user.id, JSON.stringify(guide));
  return guide;
}

// src/index.ts
var PORT = Number(process.env.PORT ?? 3001);
var HOST = process.env.HOST ?? "127.0.0.1";
var db = openDb();
seedContent(db);
var emailSchema = z.string().trim().max(160).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "\u90AE\u7BB1\u683C\u5F0F\u4E0D\u6B63\u786E");
var passwordSchema = z.string().min(6, "\u5BC6\u7801\u81F3\u5C11 6 \u4F4D").max(128, "\u5BC6\u7801\u592A\u957F");
var nameSchema = z.string().trim().min(1).max(40);
var registerBody = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: nameSchema.optional()
}).strict();
var loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).strict();
var profileBody = z.object({ name: nameSchema }).strict();
var passwordChangeBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema }).strict();
var visitingBody = z.object({ spotId: z.string().trim().min(1).max(200).nullable() }).strict();
var objectBody = z.custom(
  (value) => !!value && typeof value === "object" && !Array.isArray(value)
);
var planDatesSchema = z.object({ start: z.string().min(1).max(20), end: z.string().min(1).max(20) });
var planKindSchema = z.enum(["walk", "relax", "busy", "hotel", "cut"]);
var citySchema = z.enum(["hangzhou", "chengdu", "suzhou", "chongqing"]);
var planBody = z.object({
  city: citySchema.optional(),
  dates: planDatesSchema.nullable().optional(),
  days: z.number().int().min(1).max(4).optional(),
  hotel: z.string().max(80).nullable().optional(),
  who: z.string().max(80).nullable().optional(),
  pace: z.string().max(80).nullable().optional()
}).strict();
var planAdjustBody = z.object({
  kind: planKindSchema,
  summary: z.string().max(300).optional(),
  day: z.number().int().min(1).max(4).optional(),
  params: z.any().optional()
}).strict();
var guideBody = z.object({
  day: z.number().int().min(1).max(4),
  spotId: z.string().min(1).max(200),
  guideId: z.string().min(1).max(200),
  title: z.string().max(200)
}).strict();
var recordBody = z.object({
  photos: z.array(z.string().max(2e5)).max(12).optional(),
  text: z.string().max(5e3).optional(),
  savedAt: z.string().max(60).optional()
}).strict();
var draftBody = z.object({
  title: z.string().max(200).optional(),
  city: z.string().max(60).optional(),
  route: z.string().max(500).optional(),
  feeling: z.string().max(1e4).optional()
}).strict();
var stageBody = z.object({ stage: z.enum(["before", "during", "after"]) }).strict();
var datesBody = z.object({ planDates: planDatesSchema.nullable() }).strict();
var crowdBody = z.object({
  action: z.enum(["request", "open", "dismiss", "keep", "swap"]),
  spotId: z.string().max(200).optional(),
  alternativeId: z.string().max(200).optional()
}).strict();
var adviceActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("swap"), spotId: z.string().min(1).max(200), alternativeId: z.string().min(1).max(200) }),
  z.object({
    type: z.literal("applyPlan"),
    kind: planKindSchema,
    summary: z.string().max(300),
    day: z.number().int().min(1).max(4),
    params: z.any().optional()
  }).strict(),
  z.object({ type: z.literal("navigate") }).strict(),
  z.object({ type: z.literal("dismiss") }).strict()
]);
var adviceAcceptBody = z.object({ action: adviceActionSchema.optional() }).strict();
var adviceLogBody = z.object({ id: z.string().min(1).max(300).nullable().optional() }).strict();
var snoozeBody = z.object({ minutes: z.number().int().min(1).max(1440).optional() }).strict();
var likeBody = z.object({ id: z.string().min(1).max(300), liked: z.boolean().optional() }).strict();
var followBody = z.object({ author: z.string().min(1).max(100), follow: z.boolean().optional() }).strict();
var migrateBody = z.object({ state: objectBody, overwrite: z.boolean().optional() }).strict();
var chatBody = z.object({
  message: z.string().trim().min(1).max(2e3),
  day: z.number().int().min(1).max(4).optional(),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4e3) })).max(24).optional()
}).strict();
var itineraryBody = z.object({ overrides: objectBody.optional() }).strict();
function bodyOf(schema, body, reply) {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    reply.code(400).send({
      error: "\u8BF7\u6C42\u53C2\u6570\u4E0D\u6B63\u786E",
      details: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
    });
    return null;
  }
  return parsed.data;
}
function bearer(req) {
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
}
function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email ?? null };
}
function authenticate(req, reply) {
  const token = bearer(req);
  if (!token) {
    reply.code(401).send({ error: "\u8BF7\u5148\u767B\u5F55" });
    return null;
  }
  const row = db.prepare(
    `SELECT s.token AS token, u.id AS id, u.name AS name, u.email AS email
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
  ).get(token);
  if (!row) {
    reply.code(401).send({ error: "\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55" });
    return null;
  }
  return row;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
    token,
    userId,
    (/* @__PURE__ */ new Date()).toISOString()
  );
  return token;
}
function itineraryPayload(state, raw) {
  const itineraryByKind = {};
  for (const kind of [null, "walk", "relax", "busy", "hotel", "cut"]) {
    itineraryByKind[kind === null ? "null" : kind] = computeItinerary(state, raw.cityContents, { kind });
  }
  return {
    itinerary: computeItinerary(state, raw.cityContents),
    previewItinerary: computeItinerary(state, raw.cityContents, { planDay: null }),
    itineraryByKind
  };
}
function adviceByDayPayload(state, raw) {
  const out = {};
  const total = Math.max(1, Math.min(4, Number(state.planDays) || 3));
  for (let day = 1; day <= total; day += 1) {
    out[String(day)] = computeAdvice(state, raw.cityContents, day, 0);
  }
  return out;
}
function statePayload(user, state, raw = readContent(db), extra = {}) {
  return {
    state,
    ...itineraryPayload(state, raw),
    myGuides: readUserGuideCards(db, user.id),
    adviceByDay: adviceByDayPayload(state, raw),
    ...extra
  };
}
function authPayload(user, token) {
  const state = readState(db, user.id);
  const raw = readContent(db);
  return { token, user: publicUser(user), content: raw, ...statePayload(user, state, raw) };
}
function hasProgress(state) {
  return !!state.planSaved || !!state.published || state.stage !== "before" || state.city !== "hangzhou" || !!state.planDates || state.planDays !== 3 || Object.keys(state.records ?? {}).length > 0 || state.likes.length > 0 || state.following.length > 0 || Object.keys(state.planEdits ?? {}).length > 0 || Object.keys(state.dayGuides ?? {}).length > 0 || Object.keys(state.spotSwaps ?? {}).length > 0 || Object.keys(state.adviceLog ?? {}).length > 0;
}
function applyPlanEdit(state, kind, summary, day, params) {
  const normalized = normalizePlanParams(params);
  const guides = { ...state.dayGuides };
  delete guides[day];
  const edits = { ...state.planEdits };
  const switchHotel = !!normalized?.hotelSlot || kind === "hotel" && !normalized?.editOnly;
  if (switchHotel) {
    for (const key of Object.keys(edits)) {
      const n = Number(key);
      if (n === day) continue;
      const edit = edits[n];
      if (!edit?.params?.hotelSlot) continue;
      const { hotelSlot: _drop, ...rest } = edit.params;
      const meaningful = Object.keys(rest).filter((key2) => !(key2 === "editOnly" && rest.editOnly));
      if (meaningful.length) edits[n] = { ...edit, params: rest };
      else delete edits[n];
    }
  }
  edits[day] = { kind, summary, ...normalized ? { params: normalized } : {} };
  return {
    ...state,
    planKind: kind,
    planSummary: summary,
    planDay: day,
    planEdits: edits,
    dayGuides: guides
  };
}
function markAdvice(state, id, status, until) {
  return {
    ...state,
    adviceLog: {
      ...state.adviceLog,
      [id]: { status, at: Date.now(), ...until ? { until } : {} }
    },
    activeAdviceId: null
  };
}
var app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 });
await app.register(cors, { origin: true, methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"] });
app.get("/health", async () => ({ ok: true }));
app.get("/api/v1", async () => ({
  name: "\u667A\u65C5\u4E91\u56FE API",
  version: "v1",
  status: "ok",
  message: "\u8FD9\u662F API \u57FA\u7840\u5730\u5740\uFF0C\u4E0D\u662F\u9875\u9762\u8DEF\u7531\u3002\u53EF\u76F4\u63A5\u8BBF\u95EE\u4E0B\u9762\u7684\u63A5\u53E3\u3002",
  endpoints: {
    health: "GET /health",
    auth: "POST /api/v1/auth/register | /auth/login | /auth/logout\uFF1BPUT /auth/profile | /auth/password\uFF1BGET /auth/me",
    bootstrap: "GET /api/v1/bootstrap\uFF08\u9700 Bearer token\uFF09",
    cities: "GET /api/v1/cities",
    cityContent: "GET /api/v1/cities/:id/content",
    guides: "GET /api/v1/guides?city=&status=",
    guideDetail: "GET /api/v1/guides/:id",
    spotGuides: "GET /api/v1/spots/:id/guides",
    search: "GET /api/v1/search?q=",
    me: "GET /api/v1/me/state | /me/plan | /me/guides | /me/trips | /me/records | /me/social | /me/advice-events",
    planWrites: "POST /api/v1/me/plan | /me/plan/save | /me/plan/adjust | /me/plan/guide | /me/plan/dates",
    tripWrites: "POST /api/v1/me/trip/start | /me/trip/finish | /me/journal | /me/stage | /me/reset",
    records: "POST|DELETE /api/v1/me/records/:spotId\uFF1BPUT /me/draft",
    social: "POST /api/v1/me/likes | /me/follows",
    publish: "POST /api/v1/me/publish",
    migrate: "POST /api/v1/me/migrate\uFF08\u5BFC\u5165\u65E7\u672C\u5730\u72B6\u6001\uFF09",
    advice: "GET /api/v1/me/advice?day=&tick=\uFF1BPOST /me/advice/:id/accept|dismiss|snooze",
    assistant: "POST /api/v1/assistant/chat",
    itinerary: "POST /api/v1/me/itinerary\uFF08\u6309\u53C2\u6570\u9884\u89C8\u884C\u7A0B\uFF09",
    visiting: "POST /api/v1/me/visiting\uFF08\u66F4\u65B0\u6B63\u5728\u6E38\u89C8\u7684\u7AD9\u70B9\uFF09"
  }
}));
app.get("/api/v1/health", async () => ({ ok: true }));
app.post("/api/v1/auth/register", async (req, reply) => {
  const body = bodyOf(registerBody, req.body, reply);
  if (!body) return;
  const email = body.email.toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) return reply.code(409).send({ error: "\u8BE5\u90AE\u7BB1\u5DF2\u6CE8\u518C\uFF0C\u8BF7\u76F4\u63A5\u767B\u5F55" });
  const userId = `user-${crypto.randomUUID()}`;
  const name = body.name?.trim() || email.split("@")[0].slice(0, 40) || "\u65C5\u884C\u8005";
  db.prepare(
    "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(userId, name, email, hashPassword(body.password), (/* @__PURE__ */ new Date()).toISOString());
  const token = createSession(userId);
  saveState(db, userId, INITIAL_STATE);
  const user = { id: userId, name, email };
  return reply.code(201).send(authPayload(user, token));
});
app.post("/api/v1/auth/login", async (req, reply) => {
  const body = bodyOf(loginBody, req.body, reply);
  if (!body) return;
  const email = body.email.toLowerCase();
  const row = db.prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?").get(email);
  if (!row?.password_hash || !verifyPassword(body.password, row.password_hash)) {
    return reply.code(401).send({ error: "\u90AE\u7BB1\u6216\u5BC6\u7801\u4E0D\u6B63\u786E" });
  }
  const token = createSession(row.id);
  return authPayload({ id: row.id, name: row.name, email: row.email }, token);
});
app.post("/api/v1/auth/logout", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  db.prepare("DELETE FROM sessions WHERE token = ?").run(user.token);
  return { ok: true };
});
app.get("/api/v1/auth/me", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  return { user: publicUser(user) };
});
app.put("/api/v1/auth/profile", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(profileBody, req.body, reply);
  if (!body) return;
  db.prepare("UPDATE users SET name = ? WHERE id = ?").run(body.name, user.id);
  const rows = db.prepare("SELECT id, data FROM guides WHERE source = 'user' AND author_id = ?").all(user.id);
  for (const row of rows) {
    const data = parseJson(row.data);
    data.author = body.name;
    db.prepare("UPDATE guides SET data = ? WHERE id = ?").run(JSON.stringify(data), row.id);
  }
  return { user: publicUser({ id: user.id, name: body.name, email: user.email }) };
});
app.put("/api/v1/auth/password", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(passwordChangeBody, req.body, reply);
  if (!body) return;
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id);
  if (!row?.password_hash || !verifyPassword(body.currentPassword, row.password_hash)) {
    return reply.code(400).send({ error: "\u5F53\u524D\u5BC6\u7801\u4E0D\u6B63\u786E" });
  }
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(body.newPassword), user.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND token <> ?").run(user.id, user.token);
  return { ok: true };
});
app.get("/api/v1/bootstrap", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const state = readState(db, user.id);
  const raw = readContent(db);
  return { user: publicUser(user), content: raw, ...statePayload(user, state, raw) };
});
app.get("/api/v1/cities", async () => readContent(db).cities);
app.get("/api/v1/cities/:id/content", async (req, reply) => {
  const { id } = req.params;
  const content = readContent(db).cityContents[id];
  if (!content) return reply.code(404).send({ error: "\u57CE\u5E02\u4E0D\u5B58\u5728" });
  return content;
});
app.get("/api/v1/guides", async (req) => {
  const query = req.query;
  const rows = db.prepare("SELECT id, city_id, status, source, author_id, data FROM guides ORDER BY sort").all();
  return rows.filter((row) => (!query.city || row.city_id === query.city) && (!query.status || row.status === query.status)).map((row) => {
    const data = parseJson(row.data);
    return { ...data, cityId: row.city_id, status: row.status, source: row.source, authorId: row.author_id };
  });
});
app.get("/api/v1/guides/:id", async (req, reply) => {
  const { id } = req.params;
  const row = db.prepare("SELECT data FROM guides WHERE id = ?").get(id);
  if (!row) return reply.code(404).send({ error: "\u653B\u7565\u4E0D\u5B58\u5728" });
  return parseJson(row.data);
});
app.get("/api/v1/guides/:id/comments", async (req) => {
  const { id } = req.params;
  const rows = db.prepare("SELECT data FROM guide_comments WHERE guide_id = ? ORDER BY sort").all(id);
  return rows.map((row) => parseJson(row.data));
});
app.get("/api/v1/spots/:id/guides", async (req, reply) => {
  const { id } = req.params;
  const row = db.prepare("SELECT data FROM spot_pages WHERE id = ?").get(id);
  if (!row) return reply.code(404).send({ error: "\u666F\u70B9\u653B\u7565\u9875\u4E0D\u5B58\u5728" });
  return parseJson(row.data);
});
app.get("/api/v1/search", async (req) => {
  const { q = "" } = req.query;
  const keyword = q.trim().toLowerCase();
  const rows = db.prepare("SELECT data FROM search_index ORDER BY sort").all().map(
    (row) => parseJson(row.data)
  );
  if (!keyword) return rows;
  return rows.filter(
    (item) => `${item.name ?? ""} ${item.meta ?? ""} ${item.kind ?? ""}`.toLowerCase().includes(keyword)
  );
});
app.get("/api/v1/me/state", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  return readState(db, user.id);
});
app.get("/api/v1/me/guides", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  return { myGuides: readUserGuideCards(db, user.id) };
});
app.get("/api/v1/me/trips", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const rows = db.prepare("SELECT id, city_id, stage, data, updated_at FROM trips WHERE user_id = ? ORDER BY updated_at DESC").all(user.id);
  return rows.map((row) => ({
    id: row.id,
    cityId: row.city_id,
    stage: row.stage,
    state: row.data ? parseJson(row.data) : null,
    updatedAt: row.updated_at
  }));
});
app.get("/api/v1/me/records", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const rows = db.prepare("SELECT id, trip_id, spot_id, data, updated_at FROM spot_records WHERE user_id = ? ORDER BY updated_at DESC").all(user.id);
  return rows.map((row) => ({
    id: row.id,
    tripId: row.trip_id,
    spotId: row.spot_id,
    data: row.data ? parseJson(row.data) : null,
    updatedAt: row.updated_at
  }));
});
app.get("/api/v1/me/social", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const likes = db.prepare("SELECT guide_id, created_at FROM user_likes WHERE user_id = ? ORDER BY created_at").all(user.id).map((row) => ({ guideId: row.guide_id, createdAt: row.created_at }));
  const favorites = db.prepare("SELECT kind, ref_id, created_at FROM user_favorites WHERE user_id = ? ORDER BY created_at").all(user.id).map((row) => ({ kind: row.kind, refId: row.ref_id, createdAt: row.created_at }));
  const following = db.prepare("SELECT author, created_at FROM user_follows WHERE user_id = ? ORDER BY created_at").all(user.id).map((row) => ({ author: row.author, createdAt: row.created_at }));
  return { likes, favorites, following };
});
app.get("/api/v1/me/advice-events", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const rows = db.prepare(
    "SELECT id, trip_id, advice_id, action, created_at FROM advice_events WHERE user_id = ? ORDER BY created_at"
  ).all(user.id);
  return rows.map((row) => ({
    id: row.id,
    tripId: row.trip_id,
    adviceId: row.advice_id,
    action: row.action,
    createdAt: row.created_at
  }));
});
app.post("/api/v1/me/plan", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(planBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  const raw = readContent(db);
  const city = body.city ?? current.city;
  const dates = body.dates ?? null;
  const planDays = clampPlanDays(body.days ?? daysBetween(dates), 3);
  const switching = city !== current.city;
  const next = {
    ...current,
    city,
    crowdDecision: null,
    crowdAsked: false,
    adviceLog: {},
    activeAdviceId: null,
    planDates: dates,
    planDays,
    planHotel: body.hotel ?? null,
    planWho: body.who ?? null,
    planPace: body.pace ?? null,
    spotSwaps: {},
    planKind: null,
    planSummary: "",
    planDay: null,
    planEdits: {},
    dayGuides: {},
    visitingSpotId: null,
    ...switching ? {
      stage: "before",
      planSaved: false,
      published: false,
      records: {},
      draft: defaultDraftFor(raw.cityContents, city)
    } : {}
  };
  const state = saveState(db, user.id, next);
  return statePayload(user, state, raw);
});
app.post("/api/v1/me/visiting", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(visitingBody, req.body, reply);
  if (!body) return;
  const state = saveState(db, user.id, { ...readState(db, user.id), visitingSpotId: body.spotId });
  return statePayload(user, state);
});
app.post("/api/v1/me/plan/save", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const state = saveState(db, user.id, { ...readState(db, user.id), planSaved: true, stage: "before", crowdDecision: null });
  return statePayload(user, state);
});
app.post("/api/v1/me/plan/adjust", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(planAdjustBody, req.body, reply);
  if (!body) return;
  const next = applyPlanEdit(readState(db, user.id), body.kind, body.summary ?? "", body.day ?? 1, body.params);
  const state = saveState(db, user.id, next);
  return statePayload(user, state);
});
app.post("/api/v1/me/plan/guide", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(guideBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  const edits = { ...current.planEdits };
  delete edits[body.day];
  const next = {
    ...current,
    planEdits: edits,
    planDay: current.planDay === body.day ? null : current.planDay,
    planKind: current.planDay === body.day ? null : current.planKind,
    planSummary: current.planDay === body.day ? "" : current.planSummary,
    dayGuides: { ...current.dayGuides, [body.day]: { spotId: body.spotId, guideId: body.guideId, title: body.title } }
  };
  const state = saveState(db, user.id, next);
  return statePayload(user, state);
});
app.delete("/api/v1/me/plan/guide/:day", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 1 || day > 4) return reply.code(400).send({ error: "\u5929\u6570\u4E0D\u6B63\u786E" });
  const current = readState(db, user.id);
  const guides = { ...current.dayGuides };
  delete guides[day];
  const state = saveState(db, user.id, { ...current, dayGuides: guides });
  return statePayload(user, state);
});
app.post("/api/v1/me/plan/dates", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(datesBody, req.body, reply);
  if (!body) return;
  const state = saveState(db, user.id, { ...readState(db, user.id), planDates: body.planDates });
  return statePayload(user, state);
});
app.post("/api/v1/me/trip/start", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const state = saveState(db, user.id, { ...readState(db, user.id), stage: "during", planSaved: true });
  return statePayload(user, state);
});
app.post("/api/v1/me/trip/finish", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const current = readState(db, user.id);
  const raw = readContent(db);
  const state = saveState(db, user.id, {
    ...current,
    stage: "after",
    planSaved: true,
    draft: composeDraft(current, raw.cityContents)
  });
  return statePayload(user, state, raw);
});
app.post("/api/v1/me/journal", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const current = readState(db, user.id);
  const raw = readContent(db);
  const state = saveState(db, user.id, {
    ...current,
    stage: "after",
    draft: composeDraft(current, raw.cityContents)
  });
  return statePayload(user, state, raw);
});
app.post("/api/v1/me/stage", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(stageBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  const state = saveState(db, user.id, {
    ...current,
    stage: body.stage,
    planSaved: body.stage === "before" ? current.planSaved : true,
    published: body.stage === "after" ? current.published : false
  });
  return statePayload(user, state);
});
app.post("/api/v1/me/records/:spotId", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(recordBody, req.body, reply);
  if (!body) return;
  const spotId = req.params.spotId;
  const current = readState(db, user.id);
  const record = {
    photos: body.photos ?? [],
    text: body.text ?? "",
    savedAt: body.savedAt ?? (/* @__PURE__ */ new Date()).toISOString()
  };
  const state = saveState(db, user.id, { ...current, records: { ...current.records, [spotId]: record } });
  return statePayload(user, state);
});
app.delete("/api/v1/me/records/:spotId", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const spotId = req.params.spotId;
  const current = readState(db, user.id);
  const records = { ...current.records };
  delete records[spotId];
  const state = saveState(db, user.id, { ...current, records });
  return statePayload(user, state);
});
app.put("/api/v1/me/draft", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(draftBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  const state = saveState(db, user.id, { ...current, draft: { ...current.draft, ...body } });
  return statePayload(user, state);
});
app.post("/api/v1/me/crowd", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(crowdBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  let next = current;
  if (body.action === "request") {
    if (!current.crowdAsked) next = { ...current, crowdDecision: "pending", crowdAsked: true };
  } else if (body.action === "open") {
    next = { ...current, crowdDecision: "pending", crowdAsked: true };
  } else if (body.action === "dismiss") {
    if (current.crowdDecision === "pending") next = { ...current, crowdDecision: null };
  } else if (body.action === "keep") {
    next = { ...current, crowdDecision: "keep" };
  } else if (body.action === "swap") {
    if (!body.spotId || !body.alternativeId) return reply.code(400).send({ error: "\u66FF\u6362\u9700\u8981 spotId \u4E0E alternativeId" });
    next = {
      ...current,
      crowdDecision: "swap",
      spotSwaps: { ...current.spotSwaps, [body.spotId]: body.alternativeId }
    };
  }
  const state = saveState(db, user.id, next);
  return statePayload(user, state);
});
app.post("/api/v1/me/advice/trigger", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(adviceLogBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  const log = { ...current.adviceLog };
  if (body.id) delete log[body.id];
  const state = saveState(db, user.id, {
    ...current,
    adviceLog: body.id ? log : {},
    activeAdviceId: body.id ?? null
  });
  return statePayload(user, state);
});
app.post("/api/v1/me/advice/:id/accept", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(adviceAcceptBody, req.body, reply);
  if (!body) return;
  const id = req.params.id;
  const current = readState(db, user.id);
  let next = current;
  const action = body.action;
  if (action?.type === "swap") {
    next = {
      ...next,
      crowdDecision: "swap",
      spotSwaps: { ...next.spotSwaps, [action.spotId]: action.alternativeId }
    };
  } else if (action?.type === "applyPlan") {
    next = applyPlanEdit(next, action.kind, action.summary, action.day, action.params);
  }
  next = markAdvice(next, id, "accepted");
  const state = saveState(db, user.id, next);
  return statePayload(user, state);
});
app.post("/api/v1/me/advice/:id/dismiss", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const id = req.params.id;
  const state = saveState(db, user.id, markAdvice(readState(db, user.id), id, "dismissed"));
  return statePayload(user, state);
});
app.post("/api/v1/me/advice/:id/snooze", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(snoozeBody, req.body, reply);
  if (!body) return;
  const id = req.params.id;
  const minutes = body.minutes ?? 10;
  const until = Date.now() + minutes * 60 * 1e3;
  const state = saveState(db, user.id, markAdvice(readState(db, user.id), id, "snoozed", until));
  return statePayload(user, state);
});
app.get("/api/v1/me/advice", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const query = req.query;
  const state = readState(db, user.id);
  const raw = readContent(db);
  const day = clampDayNum(query.day ?? state.planDay ?? 1, state.planDays);
  const tick = Number(query.tick);
  return { advice: computeAdvice(state, raw.cityContents, day, Number.isFinite(tick) ? tick : Date.now()) };
});
app.post("/api/v1/assistant/chat", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(chatBody, req.body, reply);
  if (!body) return;
  const state = readState(db, user.id);
  const raw = readContent(db);
  const ctx = buildPrompt(state, raw.cityContents, body.day ?? state.planDay ?? 1);
  const local = interpretChat(body.message, ctx.day, ctx.days);
  let text = null;
  let action = null;
  let source = "fallback";
  if (local?.action?.params && isSimpleLocalRequest(body.message)) {
    return { text: local.reply, action: local.action, source: "local", day: ctx.day };
  }
  try {
    const rawReply = await askAiProvider([
      { role: "system", content: ctx.prompt },
      ...(body.history ?? []).map((item) => ({ role: item.role, content: item.content })),
      { role: "user", content: body.message }
    ]);
    const parsed = parseAssistantReply(rawReply, ctx.day, ctx.days, ctx.content);
    if (parsed.action) {
      text = parsed.text;
      action = parsed.action;
      source = "ai";
    } else if (local) {
      text = local.reply;
      action = local.action;
      source = "local";
    } else {
      text = parsed.text;
      action = null;
      source = "ai";
    }
  } catch {
    if (local) {
      text = local.reply;
      action = local.action;
      source = "local";
    }
  }
  if (source === "fallback") {
    return {
      text: "\u8FD9\u7248\u52A9\u624B\u5148\u6309\u672C\u5730\u65B9\u6848\u7ED9\u4F60\u51E0\u4E2A\u8C03\u6574\u65B9\u5411\uFF0C\u70B9\u4E00\u4E2A\u5C31\u80FD\u76F4\u63A5\u6539\u884C\u7A0B\u3002",
      action: null,
      source: "fallback",
      day: ctx.day
    };
  }
  return { text: text ?? "", action, source, day: ctx.day };
});
app.post("/api/v1/me/itinerary", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(itineraryBody, req.body, reply);
  if (!body) return;
  const state = readState(db, user.id);
  const raw = readContent(db);
  return { days: computeItinerary(state, raw.cityContents, body.overrides ?? {}) };
});
app.post("/api/v1/me/likes", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(likeBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  let likes = current.likes;
  if (typeof body.liked === "boolean") {
    likes = body.liked ? likes.includes(body.id) ? likes : [...likes, body.id] : likes.filter((x) => x !== body.id);
  } else {
    likes = likes.includes(body.id) ? likes.filter((x) => x !== body.id) : [...likes, body.id];
  }
  const state = saveState(db, user.id, { ...current, likes });
  return statePayload(user, state);
});
app.post("/api/v1/me/follows", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(followBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  let following = current.following;
  if (typeof body.follow === "boolean") {
    following = body.follow ? following.includes(body.author) ? following : [...following, body.author] : following.filter((x) => x !== body.author);
  } else {
    following = following.includes(body.author) ? following.filter((x) => x !== body.author) : [...following, body.author];
  }
  const state = saveState(db, user.id, { ...current, following });
  return statePayload(user, state);
});
app.post("/api/v1/me/publish", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const current = readState(db, user.id);
  const raw = readContent(db);
  const guide = publishUserGuide(db, user, current, raw.cityContents);
  const state = saveState(db, user.id, { ...current, published: true });
  const content = readContent(db);
  return statePayload(user, state, content, { guide, content });
});
app.post("/api/v1/me/migrate", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const body = bodyOf(migrateBody, req.body, reply);
  if (!body) return;
  const current = readState(db, user.id);
  if (!body.overwrite && hasProgress(current)) {
    return reply.code(409).send({ error: "\u5F53\u524D\u8D26\u53F7\u5DF2\u6709\u65C5\u884C\u6570\u636E\uFF0C\u8BF7\u786E\u8BA4\u540E\u518D\u8986\u76D6" });
  }
  const merged = { ...current, ...body.state, activeAdviceId: null };
  let state = saveState(db, user.id, merged);
  const raw = readContent(db);
  if (state.published) publishUserGuide(db, user, state, raw.cityContents);
  const content = readContent(db);
  return { ...statePayload(user, state, content), content, migrated: true };
});
app.post("/api/v1/me/reset", async (req, reply) => {
  const user = authenticate(req, reply);
  if (!user) return;
  const state = saveState(db, user.id, INITIAL_STATE);
  return statePayload(user, state);
});
app.put(
  "/api/v1/me/state",
  async (_req, reply) => reply.code(410).send({ error: "\u6574\u4EFD\u72B6\u6001\u5199\u5165\u5DF2\u5E9F\u5F03\uFF0C\u8BF7\u4F7F\u7528 /api/v1/me \u4E0B\u7684\u7EC6\u7C92\u5EA6\u63A5\u53E3" })
);
app.listen({ port: PORT, host: HOST }).then(() => {
  console.log(`\u667A\u65C5\u4E91\u56FE API: http://${HOST}:${PORT}/api/v1`);
});
