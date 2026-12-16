# 智旅云图 API（Vercel 部署包）

本目录是 `zhilvyuntu/server` 的 Vercel Serverless 部署包，入口为 `src/index.js`。
`src/index.js` 是用 esbuild 打包后的 Fastify 服务，已内联种子内容和共享领域代码，保留的 npm 运行时依赖由 Vercel 安装。

仓库：https://github.com/ly-637/zhilvyuntu-server

## 用 GitHub 导入 Vercel

1. 登录 https://vercel.com （Hobby 免费方案，通常无需绑卡），点击 **Add New → Project**，选择 GitHub 仓库 `ly-637/zhilvyuntu-server`。
2. 保持 Root Directory 为空，Framework Preset 会自动识别为 **Fastify**（Node.js 24.x）；不要填写 Build Command 或 Output Directory。
3. 在 Environment Variables 添加：

| 变量 | 说明 |
| --- | --- |
| `TURSO_DATABASE_URL` | Turso 数据库 URL（`libsql://...`） |
| `TURSO_AUTH_TOKEN` | Turso 数据库访问 token（不是数据库 URL；在 https://app.turso.tech 数据库页的 Create Token/Get Token/Connect 生成） |
| `ALIYUN_MAAS_BASE_URL` / `ALIYUN_MAAS_API_KEY` / `ALIYUN_MAAS_MODEL` | 可选，AI 助手配置 |

4. 点击 **Deploy**。无需设置 `HOST` 或 `PORT`；Vercel 会自动注入端口并启动入口。

部署完成后，后端 API 基地址是 `https://<project>.vercel.app/api/v1`，健康检查为 `https://<project>.vercel.app/api/v1/health`。
首次冷启动会自动建表并写入种子内容；用户数据持久化在 Turso，Vercel 本地文件仅作为临时 replica。
