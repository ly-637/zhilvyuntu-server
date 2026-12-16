# 智旅云图 API（Render 部署包）

本目录是 `zhilvyuntu/server` 的生产构建产物，供 Render Web Service 部署。

仓库：https://github.com/ly-637/zhilvyuntu-server

## 一键创建 Render Blueprint

打开：https://render.com/deploy?repo=https://github.com/ly-637/zhilvyuntu-server

需要登录免费 Render 账号；创建过程中填写 `TURSO_DATABASE_URL` 与 `TURSO_AUTH_TOKEN` 两个环境变量。

## 手动创建 Web Service

- Runtime: Node
- Plan: Free
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/api/v1/health`

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `TURSO_DATABASE_URL` | Turso 数据库 URL（`libsql://...`） |
| `TURSO_AUTH_TOKEN` | Turso 数据库访问 token |
| `HOST` | `0.0.0.0`（已写在 `render.yaml`） |
| `PORT` | Render 自动注入，无需手动设置 |
| `ALIYUN_MAAS_BASE_URL` / `ALIYUN_MAAS_API_KEY` / `ALIYUN_MAAS_MODEL` | 可选，AI 助手配置 |

首次启动会自动创建表并导入种子内容；数据持久化在 Turso，Render 本地文件仅作为临时 replica。
