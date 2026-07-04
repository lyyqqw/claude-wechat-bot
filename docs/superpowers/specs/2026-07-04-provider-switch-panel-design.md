# 供应商切换面板设计文档

**日期**: 2026-07-04
**项目**: Claude WeChat Bot
**状态**: 已批准待实现

## 1. 概述

为 Claude WeChat Bot 的 Web 管理面板增加 API 供应商切换功能，允许用户通过面板配置多个 API 供应商（如 DeepSeek、SiliconFlow、Anthropic 等），每个 WeChat 会话可独立选择使用哪个供应商。

**关键约束**: 面板中切换的供应商 **仅** 为 WeChat Bot 服务，不影响正常的 Claude Code CLI。

## 2. 数据模型

### 2.1 供应商配置 (`providers.json`)

存储在 `%APPDATA%/claude-wechat-bot/providers.json`:

```json
{
  "providers": [
    {
      "id": "prov_deepseek_main",
      "name": "DeepSeek 主站",
      "apiKey": "sk-xxxxxxxxxxxxxxxx",
      "baseUrl": "https://api.deepseek.com/anthropic",
      "models": ["deepseek-v4-flash", "deepseek-v4-pro"],
      "createdAt": 1719000000000,
      "updatedAt": 1719000000000
    }
  ],
  "updatedAt": 1719000000000
}
```

字段说明:
- `id`: 唯一标识符，自动生成（前缀 `prov_` + 随机字符串）
- `name`: 用户可读的供应商名称
- `apiKey`: API 密钥
- `baseUrl`: API 端点 URL
- `models`: 该供应商可用的模型名称列表
- `createdAt/updatedAt`: 时间戳

### 2.2 Session 扩展

每个 `sessions/<userId>__<botId>.json` 新增字段:

```json
{
  "userId": "o9cq8...@im.wechat",
  "botId": "bot_1",
  "claudeSessionId": "uuid-xxx",
  "providerId": "prov_deepseek_main",
  "selectedModel": "deepseek-v4-flash",
  ...
}
```

- `providerId`: 引用全局供应商列表中的 ID。缺失或无效时，回退到 `process.env` 配置。
- `selectedModel`: 在选中供应商的模型列表中选中的模型名。

## 3. 后端模块: `src/providers.js`

### 3.1 接口函数

| 函数 | 用途 |
|---|---|
| `loadProviders()` | 从 `providers.json` 加载全部供应商 |
| `getProvider(id)` | 获取单个供应商，返回 `ProviderConfig \| null` |
| `addProvider({ name, apiKey, baseUrl, models })` | 新增供应商 |
| `updateProvider(id, data)` | 更新供应商字段 |
| `deleteProvider(id)` | 删除供应商（如有会话在使用则拒绝） |
| `getSessionProvider(userId, botId)` | 获取会话当前使用的供应商配置 |
| `setSessionProvider(userId, botId, providerId)` | 切换会话的供应商 |
| `fetchModelsFromProvider(baseUrl, apiKey)` | 调用供应商 `/v1/models` API 拉取模型列表 |
| `testProviderConnection(baseUrl, apiKey)` | 测试供应商连接是否可用 |

### 3.2 存储位置

- 主文件: `%APPDATA%/claude-wechat-bot/providers.json`
- 通过 `src/paths.js` 的 `getDataDir()` 解析路径

### 3.3 供应商配置优先级

当 API 调用时，配置优先级如下（高到低）:

1. 会话的 `providerId` → 查找 providers 列表 → 使用该供应商的 `apiKey` / `baseUrl`
2. 会话的 `selectedModel` → 作为 model ID
3. 回退: `process.env.ANTHROPIC_API_KEY` / `ANTHROPIC_BASE_URL` / `CLAUDE_MODEL`

## 4. Panel API 路由

在 `src/panel/server.js` 中新增以下路由:

| 方法 | 路径 | 用途 | 请求体 |
|---|---|---|---|
| `GET` | `/api/providers` | 获取全部供应商列表 | - |
| `POST` | `/api/providers` | 新增供应商 | `{ name, apiKey, baseUrl, models[] }` |
| `PUT` | `/api/providers/:id` | 更新供应商 | `{ name?, apiKey?, baseUrl?, models[]? }` |
| `DELETE` | `/api/providers/:id` | 删除供应商 | - |
| `POST` | `/api/providers/:id/activate` | 切换会话供应商 | `{ userId, botId }` |
| `POST` | `/api/providers/test` | 测试连接 | `{ apiKey, baseUrl }` |
| `POST` | `/api/providers/fetch-models` | 自动拉取模型列表 | `{ baseUrl, apiKey }` |
| `GET` | `/api/providers/session/:userId` | 获取会话当前供应商 + 可用模型 | - |

## 5. 前端: 供应商管理页面

### 5.1 新增组件

**`panel-ui/src/pages/ProvidersPage.tsx`**:
- 页面结构完全沿用现有 `BotsPage.tsx` 模式
- 使用 `useRef` + `useGSAP` + `gsap.fromTo` 实现入场动画
- CSS 类名遵循现有规范: `.gsap-card`、`.gsap-title` 等
- 绿色主题、卡片样式、字体全部复用现有设计系统

**页面布局**:
- 顶部: `header-row` 包含标题 + "添加供应商" 按钮
- 卡片列表: 每张卡片显示供应商信息、状态、操作按钮
- 激活状态用绿点表示，非激活显示"激活"按钮
- 每张卡片包含: 名称、Base URL、模型列表、操作按钮组

**添加/编辑对话框**: 模态框表单，包含名称、API Key、Base URL、模型列表字段，以及"测试连接"和"从接口拉取模型列表"功能按钮。

### 5.2 Session 页面增强

在 `SessionsPage.tsx` 的表格中新增"供应商"列，使用下拉选择器切换。

### 5.3 Layout 导航

在 `Layout.tsx` 侧边栏导航中新增"供应商管理"项。

### 5.4 API 层

在 `panel-ui/src/api.ts` 中新增: `fetchProviders()`, `addProvider()`, `updateProvider()`, `deleteProvider()`, `activateProvider()`, `testProviderConnection()`, `fetchModelsFromProvider()`, `fetchSessionProvider()`。

## 6. Claude.js 修改

### 6.1 函数签名变更

`askClaude()` 需要接收 `userId` 和 `botId` 参数以查询会话的供应商配置。

### 6.2 供应商配置注入流程

```
askClaude(userMessage, options)
  → 从 options 获取 userId + botId
  → 调用 getSessionProviderConfig(userId, botId)
  → 如果有供应商配置:
     → apiKey → SDK env.ANTHROPIC_AUTH_TOKEN
     → baseUrl → SDK env.ANTHROPIC_BASE_URL
  → model 选择:
     1. options.model (会话 selectedModel)
     2. 供应商配置的默认模型
     3. process.env.CLAUDE_MODEL
  → 构建 SDK query options
  → 保持现有流式处理逻辑不变
```

### 6.3 隔离性保证

- 供应商配置仅存储在 `providers.json`，只被 `src/providers.js` 读取
- 配置以 SDK `env` 参数形式传入，不修改 `process.env`
- Claude Code CLI 不读取 `providers.json`，完全隔离

## 7. WeChat 命令增强

在 `src/index.js` 的 `handleMessage()` 中:

### `/model` 命令
- `/model`: 显示当前供应商名称 + 可用模型列表
- `/model <name>`: 在当前供应商的模型列表中切换

### `/providers` 命令（新增）
- `/providers`: 列出所有可用供应商
- `/providers <id>`: 切换到指定供应商

### 输出格式
- 纯文本，无 emoji，格式与现有命令风格一致

## 8. 文件变更清单

| 文件 | 操作 | 说明 |
|---|---|---|
| `src/providers.js` | **新增** | 供应商配置 CRUD + 会话关联 + 模型探测 |
| `src/claude.js` | 修改 | 每次调用前读取会话供应商配置；函数签名增加 userId/botId |
| `src/index.js` | 修改 | `/model` 增强 + 新增 `/providers` 命令支持 |
| `src/panel/server.js` | 修改 | 新增 8 条 API 路由 |
| `panel-ui/src/api.ts` | 修改 | 添加供应商相关 API 调用函数 |
| `panel-ui/src/pages/ProvidersPage.tsx` | **新增** | 供应商管理页面 |
| `panel-ui/src/App.tsx` | 修改 | 添加 `/providers` 路由 |
| `panel-ui/src/components/Layout.tsx` | 修改 | 侧边栏添加"供应商管理"导航项 |

## 9. 版本号

本次为新增重要功能，按项目规范版本号 `minor +1`。

## 10. 未涵盖的功能（未来可扩展）

- 供应商用量统计 / 费用监控（如 cc-switch 的 usage dashboard）
- 故障自动切换 / fallback 链
- 全局代理设置
