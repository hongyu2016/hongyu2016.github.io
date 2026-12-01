---
title: FastAPI + LangGraph + Vue3：多轮对话预约系统
tags:
  - AI
  - Ollama
  - Python
  - Vue
  - FastAPI
  - LangGraph
  - MySQL
  - RAG
categories:
  - 全栈
  - AI
abbrlink: bcc4ea0e
date: 2026-12-01 20:20:11
---

> 项目仓库：https://gitee.com/yugeai/smart-lab-booking

先看效果。学生端打开 AI 助手，用一句自然语言问"明天有哪些实验室可以预约"，助手列出所有空间的可约时段；接着说"帮我预约机器人实验室，下午一点的"，它补全信息、列清单、等我确认后才真正提交：

![](student-ai-chat.png)

完整的预约过程录屏：

{% video student-booking.mp4 %}

管理端则负责审核，通过后学生就能按时段使用实验室：

{% video admin-review.mp4 %}

差别不在于"能不能聊天"，而在于**敢不敢把写操作交给大模型**。这篇文章记录我用 FastAPI + LangGraph + Vue3 从零搭一个实验室预约系统的过程：大模型只负责理解意图，真正的查询和提交全部走确定性代码——以及我为了让它"不瞎约、不瞎答"踩过的那些坑。

<!-- more -->

## 1. 为什么要做这个

实验室/会议室预约是个很典型的业务系统：有角色权限、有状态流转、有多轮交互。市面上同类产品不少，但把 **LLM Agent 嵌进真实业务闭环**的开源实践不多——大多数 Demo 停留在"和模型对话"这一层，没有落到数据库，也没有处理多轮补槽、误操作防护这些脏活。

所以这个项目的目标是：

1. 完整的业务闭环：注册登录 → 浏览实验室 → 预约 → 管理员审核 → 查看我的预约；
2. AI 助手能用自然语言完成**查询、预约、取消**三类操作，且绝不绕过业务规则；
3. 全程本地运行：LLM 用本机 Ollama（qwen2.5:7b），embedding 用 bge-m3，不依赖任何外部 API；
4. Agent 的每一步思考、工具调用都通过 SSE 实时可见，过程可观测。

第 2 条是最难的。大模型天然喜欢"自由发挥"——编造数据、跳过确认、把查询当成提交。这个项目一半的代码量，其实都花在**怎么让它不发挥**上。

## 2. 技术选型与整体架构

项目采用 monorepo 结构：

```
smart-lab-booking/
├── packages/frontend/    # Vue3 + Pinia + Vite + Element Plus
└── packages/backend/     # FastAPI + SQLAlchemy + MySQL
```

| 层 | 技术 | 说明 |
|---|---|---|
| 前端 | Vue3 + Pinia + Vite + Element Plus | 路由守卫区分学生/管理员菜单，`@` 别名指 src |
| 后端 | FastAPI + SQLAlchemy 2.x + MySQL | JWT 认证 + RBAC，数据库表全部由 models 定义 |
| AI 编排 | LangGraph | 状态图驱动：意图 → 槽位 → 工具/检索 → 提交 |
| LLM | Ollama qwen2.5:7b | OpenAI 兼容接口，全流程离线 |
| 意图分类 | Instructor | 结构化 JSON 输出 + Pydantic 校验自动重试 |
| RAG | ChromaDB + bge-m3 | 实验室规则问答，检索失败降级关键词 |
| 实时推送 | SSE (sse-starlette) | 推送思考过程、工具调用、最终回复 |

Agent 的核心是一张 LangGraph 状态图：

```text
                     ┌── rules ──→ rag ─────────┐
                     │                         │
START ──→ classify ──┼── query ──→ tools ──────┼──→ respond ──→ END
                     │                         │
                     ├── booking ─→ clarify ───┤
                     │             └─ submit ──┘
                     └── chat / followup ──────┘
```

五个意图（查询 / 规则 / 预约 / 闲聊 / 追问）分流到不同节点，写操作（booking）必须经过 `clarify` 补全槽位并拿到显式确认，才能进 `submit`。这张图是我后来重构的结果——最初版本把所有逻辑塞在一个文件里，意图识别和业务处理搅在一起，出了几次事故之后才拆成现在这样。

## 3. 功能展示

### 3.1 学生端

首页概览各实验室状态：

![](student-home.png)

实验室列表支持按名称搜索，点进详情可以看到开放时段、设备清单，并直接预约：

![](student-lab-list.png)

![](student-lab-detail.png)

「我的预约」里可以查看预约状态，待审核的单子能取消：

![](student-my-bookings.png)

AI 助手支持多轮：问时段、指定实验室和时间、确认提交，全程不掉上下文。

### 3.2 管理端

管理员首页的数据看板：

![](admin-home.png)

实验室与设备管理、用户管理：

![](admin-lab-list.png)

![](admin-device-list.png)

![](admin-user-manage.png)

预约审核——通过/驳回都会同步给学生端：

![](admin-booking-review.png)

## 4. 重点与难点

这一部分是全文最值钱的地方。AI Demo 和可用系统之间的差距，全在这里。

### 4.1 防发散：LLM 只分类，不答题

最初版本的 Agent 把用户消息直接丢给 LLM 生成回答，结果它开始**编造数据**——没查数据库就报时段，甚至反过来跟用户索要账号密码。业务系统里这是零容忍的。

解法是分层：

- **业务回答全部走确定性模板**：查时段、列实验室、确认清单，都由代码拼装，LLM 摸不到数据；
- **LLM 只做两件事**：意图分类、纯闲聊兜底，温度压到 0.1；
- 模板回答里可以带工具查出的真实数据，但措辞、格式完全固定。

这样即使模型抽风，最坏结果也只是"意图判错"，不会出现数据幻觉。

### 4.2 意图识别：三次事故换来的护栏

意图识别是整个 Agent 的咽喉，我在这上面翻了三次车：

**事故一：查询句被判成预约。** 用户问"明天有哪些实验室可以预约"，系统直接提交了一个预约——因为续聊逻辑见到"明天"就以为是补槽位，加上确认词里有"可以"。修复后形成两条铁律：

- **查询护栏**：句子里有疑问语气（哪些/什么/吗）就强制只读，哪怕 LLM 判成预约也拦下；
- **显式确认状态机**：必须上一轮展示过确认清单（`awaiting_confirmation=True`），且用户**整句**是"确认预约"，才允许提交。"可以"、"好的"这类歧义词从确认词表里删掉。

**事故二：泛查询瞎填参数。** "哪些会议室可以预约"没指定具体实验室，LLM 调工具时把必填的 `lab_id` 填成了 0。解法是让工具支持"查全部"语义（`lab_id=0`）+ 关键词过滤（`keyword=会议室`），并在工具调用前做**参数对齐**——日期、类型词一律以用户当前消息的解析结果为准，不信任 LLM 传参。

**事故三：上下文丢失。** 先问"明天有哪些实验室"，再说"生物信息实验室，下午一点的"，助手又把日期问了一遍——因为查询分支不提取槽位，"明天"没有存下来。解法是槽位回填：进入预约流程时，从最近的用户消息里把说过的日期、空间名找回来。

三次事故之后，我给意图识别建了一个**评测集**（`tests/intent_cases.json`，28 条标注问法 + 护栏用例），分两层跑：

```text
=== 规则快测 ===  43/43 (100%)    # 不调 Ollama，毫秒级
=== LLM 评测 ===  28/28 (100%)    # 走真实 intent_node，含 Instructor + 护栏
```

每次改 prompt 或护栏逻辑就跑一遍。这套评测后来好几次抓到我改 A 坏 B 的回归——没有它，护栏逻辑改起来就是凭感觉。

### 4.3 结构化输出：Instructor 替掉手写正则

LLM 分类输出原本靠正则从文本里抠 JSON，格式千奇百怪。换成 Instructor 之后：

```python
result = client.chat.completions.create(
    model=settings.llm_model,
    response_model=IntentResult,   # intent: Literal[...] + confidence: float(0~1)
    messages=[...],
    max_retries=1,
)
result.intent      # 直接拿到校验过的结果
```

类型不合法会自动重试，手写解析那十几行全部删掉。一个版本坑值得记录：Instructor 最新版要求 `openai>=2.0`，而 `langchain-openai 0.3.3` 卡死 `openai<2.0`，所以锁了 `instructor==1.11.2`。

### 4.4 SSE 流式：过程可观测，但 DB 会话是个陷阱

SSE 推送 `node / thought / tool_call / tool_result / done` 五类事件，前端能看到 Agent "正在检索知识库 → 调用工具 → 生成回复"的完整轨迹。实现上是 `asyncio.Queue` 的生产者-消费者模型，LangGraph 节点里同步调 `emit` 往队列塞事件。

真正的坑在数据库会话生命周期：**FastAPI 的依赖注入 `DbDep` 在 `StreamingResponse` 第一次 yield 之后就关闭了**，Agent 执行完再写库直接 `DetachedInstanceError`。解法是持久化时单独开 `SessionLocal`：

```python
with SessionLocal() as save_db:   # 不能复用外层注入的 db
    saved = save_db.query(ChatSession)...
    save_db.commit()
```

这个坑没有任何报错提示指向根因，是盯着堆栈揣摩半天才想明白的。

### 4.5 多轮槽位管理：一个隐式的状态机

预约对话本质是个表单填充状态机：槽位（实验室/日期/时段/设备）跨轮继承、逐项补全、确认后提交、取消后清空。几个关键设计：

- 槽位持久化在 `chat_sessions.pending_slots`（JSON），确认状态用内部键 `_awaiting_confirmation` 一起存，不改表结构；
- 确认后立即清空槽位，防止残留影响下一轮；
- "算了，不预约了"识别为 `cancel` 意图，清空槽位直接终止——但"取消预约的规则是什么"是规则查询，判定顺序上查询护栏优先于取消，否则会误伤。

### 4.6 RAG：bge-m3 + 降级兜底

实验室规则（开放时间、取消政策、违约处理）存 MySQL，用 ChromaDB 做向量检索。embedding 用 Ollama 本地的 `bge-m3`，通过自定义 `EmbeddingFunction` 接入。Ollama 不可用时降级为关键词检索，保证问答不中断。

## 5. 踩坑记录

**1. langchain-openai 与 Instructor 的 openai 版本冲突。** 见 4.3，锁 `instructor==1.11.2` + `openai==1.109.1` 才能共存。

**2. ChromaDB 默认下载 79MB 的 MiniLM。** 首次运行悄悄下载 all-MiniLM-L6-v2，还因 telemetry 报 `posthog.capture()` 异常。解法：embedding 换 bge-m3，锁 `posthog==3.8.3`。

**3. requirements.txt 编码。** Windows 下 pip 默认 GBK 解码，中文注释直接 `UnicodeDecodeError`。文件必须存成 **UTF-8 with BOM**，BOM 头会让 pip 自动切到 UTF-8。


## 6. 小结

这个项目对我而言不是"跑通了一个 AI Demo"，而是回答了一个更实际的问题：**怎么让大模型在一个有真实约束的业务系统里干活，还不出事。**

结论是"分工"：模型做理解（意图、指代、省略句），代码做执行（查询、校验、提交）。模型碰不到数据库，业务结果全部由确定性代码产出；模型判错时，护栏兜底；护栏改动时，评测集把关。三层叠下来，Agent 才敢放进有写操作的场景。

后续计划：给预约加日历视图、审批流加上多级节点、把评测集扩到上百条覆盖更多问法。仓库在 [gitee.com/yugeai/smart-lab-booking](https://gitee.com/yugeai/smart-lab-booking)，欢迎交流。
