---
title: 8GB 显卡跑通 QLoRA：Qwen2.5-7B 广告文案微调与前后对照评测
tags:
  - AI
  - Ollama
  - Python
  - SwanLab
  - Transformers
  - Unsloth  
categories:
  - 全栈
  - AI
abbrlink: 93417dac
date: 2026-12-01 13:51:39
---

> 项目仓库：https://gitee.com/yugeai/model-fine-tuning

先看结果。同样的输入：「裤 背带裤 微喇裤」。

微调前，模型把它当成一道名词解释题，讲什么是背带裤、什么是微喇裤，最后还补一句"如果您需要购买这些类型的裤子或了解更详细的信息，可以提供更多的需求……"：

![](before-ollama.png)

微调后，同样的输入，输出变成了一段可以直接挂到商品页上的文案——"背带裤是时下流行的一款裤型……以黑色为主色……微喇裤型设计，修饰腿型，遮肉显瘦……"：

![](after-ollama.png)

差别不在于"会不会说话"，而在于"像不像广告文案"。这篇文章记录我在一台 8GB 显存的笔记本上，怎么把 Qwen2.5-7B 微调成一个电商文案写手，并且用可复现的评测证明：这些变化确实来自微调，而不是提示词幻觉。

<!-- more -->

## 1. 为什么要做这个

电商上新节奏很快，一个店铺一天可能要上几十个 SKU。运营同学拿着一堆属性词——颜色、面料、版型、风格——要写成一段有卖点的广告文案。这件事看着简单，实际很费人：写得快就容易干巴巴，写得细又慢，而且不同人写的风格不统一。

通用大模型直接拿来用，效果也不理想。它不是不知道这些词，而是默认进入了"解释概念"的模式：先给你分点科普，再礼貌地问"还需要什么帮助"。这恰恰是广告场景最不想要的——啰嗦、没有购买欲、格式散。

所以这个项目的目标很明确：

1. 输入商品属性关键词，输出一段**自然、简短、有卖点**的中文广告文案；
2. 全程在一张 **8GB 显卡**上完成，不租云 GPU；
3. 不只"感觉变好了"，而是要做**同条件前后对照评测**，让微调效果可量化、可复现；
4. 最终导出成 GGUF，放进 Ollama 能真正跑起来。

第 3 条是我最看重的。网上很多微调教程跑完训练就结束了，既没有基线也没有对照，很难说清楚"到底是不是微调的功劳"。这个项目从一开始就把 before/after 设计成了唯一变量对比。

## 2. 技术选型：为什么不只用提示词，也不上 RAG

面对"让模型按某种风格输出"这件事，通常有三条路。我先把它们摆在一起看：

![](tech-choice.png)

### 2.1 SYSTEM prompt / few-shot：够用，但有天花板

SYSTEM prompt 确实是第一反应，也是最便宜的方案。事实上，本项目的基线（`before`）就是**同一个 SYSTEM prompt + 同一个 4-bit 底座**，只是不挂 LoRA。结果很能说明问题：

- 格式合格率 **1.000**，属性覆盖率 **0.968**——说明提示词已经把模型"掰"到任务上了，它知道不分点、不解释、要把属性带上；
- 文案相似度只有 **0.057**——说明它虽然听话，但写出来的东西跟数据集里的广告体几乎不沾边。

提示词改变的是"这一次请求怎么回答"，不改变模型内部的语言分布。想靠 few-shot 补风格，就得每次请求都带示例，示例又受 context 长度限制；而且它是软约束，属性一多就容易漂移。换一个应用、换一个会话，还得重新维护同一段提示词。

### 2.2 RAG：解决"知道什么"，不解决"怎么写"

RAG 适合知识密集型任务：客服问答、文档检索、内部知识库。它的价值是让模型查到事实、能溯源、更新知识只要替换文档。

但这个任务的属性**已经写在输入里了**，不需要再去查任何外部知识。上 RAG 只会引入向量库、检索延迟和召回质量这些新变量，却对"文案像不像广告体"没有帮助。方向不对，再精致也没用。

### 2.3 模型微调：把风格写进权重

微调解决的是另一类问题：风格、格式、领域表达习惯。它把"属性 → 广告体"的统计规律写进 LoRA 权重，推理时提示可以很短，输出更稳定、更一致。代价是需要数据和算力，迭代周期比改提示词长。

QLoRA 让这件事变得可行：底座用 4-bit 量化加载，只训练约 1% 的 LoRA 参数，8GB 显卡就能跑。而这个任务恰好有现成的大规模标注数据——AdvertiseGen 有 97,484 条「属性 → 文案」样本。数据和可行性都对上了，所以最终选微调。

这里还有一个容易忽略的点：**before 和 after 两边都保留同一个 SYSTEM prompt**。这样对比时，唯一变量就是"是否挂 LoRA"，结论才站得住。

## 3. 整体流程

![](pipeline.png)

整个项目就是五步：准备数据 → 测底座基线 → QLoRA 训练 → 同条件复测 → 评测通过才导出部署。

数据集用的是 ModelScope 上的 [AdvertiseGen](https://modelscope.cn/datasets/lvjianjin/AdvertiseGen)（清华大学 CoAI 小组，CC BY 4.0）：

| 项 | 内容 |
|---|---|
| 训练集 | 97,484 条 |
| 官方 dev | 915 条，取前 300 条作独立评测集 |
| 字段 | `content`：逗号/空格分隔的商品属性；`summary`：对应广告文案 |
| 评测集处理 | 与训练集文案零重叠，避免泄漏 |

### 3.1 系统环境

| 项 | 本机配置 |
|---|---|
| 操作系统 | Windows 11 家庭版中文版 64 位（10.0.26100） |
| Python | 3.11.9，项目使用独立 `.venv` |
| PyTorch | 2.14.1+cu126，CUDA 12.6；torchvision 0.29.1+cu126 |
| GPU | NVIDIA GeForce RTX 4060 Laptop GPU，8GB 显存（驱动 595.97） |
| 内存 | 31.2GB；导出合并阶段建议至少 20GB 可用内存 |
| 微调框架 | Unsloth 2026.11.12、transformers 5.17.0、peft 0.22.0、trl 1.15.0、accelerate 1.16.0、bitsandbytes 0.50.2 |
| 数据与下载 | datasets 4.8.5、modelscope 1.40.3 |
| 可视化 | SwanLab 0.10.6、TensorBoard 2.21.0、matplotlib 3.11.2 |
| 部署 | Ollama 0.40.19 |
| 工程目录 | `D:\myWork\AI\model-fine-tuning` |

依赖版本固定在 `requirements.txt` 和 `requirements-torch.txt` 中。为了可复现，文章里的结果都基于这组版本，不建议中途随意升级 torch 或 transformers。

### 3.2 为什么数据源选 ModelScope，训练放在本地

一开始找数据集时，我优先考虑的是 Hugging Face，因为很多英文教程默认从那里下载模型和数据集。但在国内合规上网条件下，Hugging Face 无法访问。为了让复现步骤对国内读者更友好、少折腾网络，最终改用魔搭 ModelScope 上的 AdvertiseGen，并用 `modelscope` SDK 直接下载。

Colab 也是类似情况。它确实是入门微调的常见平台，但在同样的合规上网条件下无法稳定使用；免费额度、运行时长、磁盘空间和断连恢复，也不适合跑完整的“500 步训练 + 评测 + GGUF 导出”流程。所以最后直接用本机 Windows + RTX 4060 Laptop 8GB 完成训练、评测和导出。

这个选择反而让项目更贴近真实工程环境：不假设有稳定的海外网络和云端 GPU，而是在有限显存、本地磁盘、固定依赖版本下，把完整闭环跑通。

## 4. 关键实现

### 4.1 把 CSV 变成 SFT 数据

下载的原始 CSV 字段分隔符不统一（train 用逗号，dev 用空格），先归一化，再拼成标准的 `messages` 格式：

```python
def normalize_attrs(content: str) -> list[str]:
    for sep in (",", "*", "，"):
        content = content.replace(sep, " ")
    seen, out = set(), []
    for a in content.split():
        if a.strip() and a.strip() not in seen:
            seen.add(a.strip())
            out.append(a.strip())
    return out

def row_to_messages(attrs, summary):
    return {"messages": [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": " ".join(attrs)},
        {"role": "assistant", "content": summary},
    ]}
```

评测集从官方 dev 里划 300 条，同时从训练集里剔除文案完全相同的样本，保证零重叠。

### 4.2 加载 4-bit 底座并挂 LoRA

```python
model, tokenizer = FastModel.from_pretrained(
    model_name=str(MODEL_LOCAL_DIR),
    max_seq_length=MAX_SEQ_LENGTH,
    load_in_4bit=True,
    dtype=None,
)

model = FastModel.get_peft_model(
    model,
    r=16, lora_alpha=16, lora_dropout=0.0,
    bias="none",
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                    "gate_proj", "up_proj", "down_proj"],
    use_gradient_checkpointing="unsloth",
    random_state=3407,
)
```

关键超参：500 步、学习率 5e-5、warmup 25 步、cosine 衰减、batch 1 + 梯度累积 16（等效 batch 16）、每 125 步评估一次。

### 4.3 训练曲线

![](train-loss.png)

train/loss 从约 3.9 快速下降到 1.5 附近，后半段非常平缓，没有反弹。

![](eval-loss.png)

eval/loss 在 125 / 250 / 375 步分别是 1.6155 / 1.5641 / 1.5457，一路下降。train 和 eval 的差值只有 0.01~0.03，曲线贴合，**没有过拟合**。

![](train-learning_rate.png)

学习率先 warmup 到 5e-5，再按 cosine 平滑衰减到接近 0，这是比较稳的调度方式。

### 4.4 判分器：不调用模型，纯规则

先看一个很容易踩的坑：**只看属性覆盖率，底座也能拿满分，但它根本不是广告文案。**

![](judge-trap.png)

这也是我把相似度、格式合格率一起纳入综合分的原因。评测必须可复现，所以判分没有用 LLM 当裁判，而是三个纯规则指标：

| 指标 | 算法 | 作用 |
|---|---|---|
| 属性覆盖率 | 字面命中 → 前缀近似 → 同义表达映射 | 检查有没有漏掉商品属性 |
| 文案相似度 | 生成文案与标准文案的 2-gram Jaccard | 检查像不像广告文案 |
| 格式合格率 | 无"类型:"等参数标签，长度 40~400 字 | 抓底座的参数罗列问题 |

综合分 = 覆盖×0.5 + 相似×0.3 + 格式×0.2。

```python
def judge(prediction, attrs, reference):
    hit = sum(1 for a in attrs if _attr_hit(a, prediction))
    coverage = hit / len(attrs) if attrs else 0.0
    pg, rg = _grams(prediction), _grams(reference)
    similarity = len(pg & rg) / len(pg | rg) if (pg | rg) else 0.0
    label_hits = len(re.findall(r"(类型|材质|颜色|风格|款式)\s*[:：]", prediction))
    format_ok = label_hits == 0 and 40 <= len(prediction) <= 400
    score = coverage * 0.5 + similarity * 0.3 + (0.2 if format_ok else 0.0)
    return {...}
```

这里有个坑值得单独说：一开始我用纯字面匹配，结果 after 的覆盖率反而低于 before。查了几条样例才发现是判分器误判——「上衣」在文案里写成了「卫衣」「衬衫」，「格子」写成了「格纹」，「显瘦」写成了「修身」。模型没写错，是判分器太死。于是加了一张高频同义词映射表 `_attr_hit()` 按字面 → 前缀 → 同义三层匹配，并用 `--rescore` 从已有结果重算分数，不用重新生成。

更严谨的做法是用 embedding 语义相似度，它可以自动处理任意同义表达。本项目没有采用，是为了让判分绝对可复现、零外部依赖；当前口径是**同义词映射表 + 人工抽检 `detail.csv` 兜底**，长尾表达可能漏判。要升级的话，替换 `_attr_hit()` 就行，其余流程不变。

### 4.5 评测结果

![](metrics-compare.png)

| 指标 | 微调前 | 微调后 | 变化 |
|---|---|---|---|
| 综合分 | 0.701 | **0.712** | +0.011 |
| 属性覆盖率 | 0.968 | **0.971** | +0.003 |
| 文案相似度 | 0.057 | **0.090** | **+58%** |
| 格式合格率 | 1.000 | 0.997 | -0.003 |
| 平均长度 | 125 字 | 81 字 | 更短 |

属性覆盖和格式两项本来就很高，微调几乎没有提升空间；真正的变化在**相似度 +58%** 和**平均长度从 125 字降到 81 字**——文案从"解释型长段落"变成了"短句堆卖点的广告体"。

诚实地说，综合分只涨了 0.011，相似度 0.090 的绝对值也不高。所以我不打算把它吹成"效果惊人"。这个项目值得展示的是：**同底座、同量化、同 prompt、同评测集，唯一变量是 LoRA，指标确实动了，而且整个过程可复现。**

## 5. 踩坑记录

这一部分可能是全文最"值钱"的地方，因为教程里通常不会写。

**1. 中文用户名导致 Triton 编译崩溃。** 工程目录在中文路径下，Triton 会崩。解决办法是训练脚本第一行就 `import _env_setup`，它会提前设置临时目录。这个 import 不能删、不能挪到后面。

**2. torch 装成 CPU 版。** `torch.cuda.is_available()` 返回 False。要先卸载 `torch torchvision`，再按 `requirements-torch.txt` 重装 CUDA 版。

**3. requirements.txt 编码。** 文件必须是带 UTF-8 BOM 的编码，去掉 BOM 后会报 `UnicodeDecodeError: 'gbk' codec`。

**4. SwanLab 的 `No active Run` / `SettingsError`。** transformers 的回调在无 active run 时会直接抛异常，所以代码里先探测登录状态，然后主动 `swanlab.init()`。另外**不要设置 `SWANLAB_PROJECT` 环境变量**，0.10.x 会把它当复杂类型做 JSON 解析。

**5. 判分器误判。** 见 4.4，纯字面匹配会冤枉模型。

**6. GGUF 导出三连坑：**

- `base model should be a 16bit...is nf4` ——Unsloth 的 GGUF 导出强制走 16-bit 合并，训练用的 4-bit nf4 底座会被拒绝。解决办法是单独下载一份 16-bit 底座，**只用于导出**；训练、评测仍用 4-bit。
- `Cannot copy out of meta tensor` ——8GB 显卡装不下 16-bit 模型，accelerate 会把层 offload 到磁盘，LoRA 权重留在 meta 设备，合并时读不到真实张量。解决办法是导出时显式 `device_map="cpu"`，把整份底座放进内存（约需 20GB），逐层合并。
- `ollama create` 报 `400 Bad Request: invalid model name` ——Unsloth 实际把 GGUF 写到 `_gguf` 子目录，文件名也和导出目录不一致。脚本按目录名猜了一个不存在的 `FROM` 路径，Ollama 找不到就把字符串当远程模型名解析。改成递归查找真实 `.gguf` 并写进 Modelfile 即可。

另外，Ollama 0.34.1 起 Modelfile 已不支持 `ADAPTER` 指令，adapter 必须合并成完整 GGUF 才能导入。

## 6. 导出与部署

评测有提升才做这一步：

```powershell
python tools/download_base_16bit.py       # 约 14.5GB，仅导出用
python tools/merge_export.py --run-name ads-v1
cd outputs\experiments\ads-v1\gguf
ollama create qwen2.5-7b-ads-v1 -f Modelfile
ollama run qwen2.5-7b-ads-v1
```

三种权重各有分工，别搞混：

| 版本 | 体积 | 用途 |
|---|---|---|
| bnb-4bit（nf4） | 5.2GB | 训练 + 评测：8GB 显存装不下 16-bit |
| 16-bit | 14.5GB | 仅导出时的高精度合并底稿 |
| GGUF q4_k_m | 约 4.7GB | 最终部署，量化后又回到 4-bit |

导出默认走 CPU 合并，约 10~30 分钟，内存建议 20GB 以上。确认 Ollama 导入成功后，16-bit 合并中间产物可以删掉，省约 15GB 磁盘。

## 7. 小结

这个项目对我而言不是"跑通了一个微调教程"，而是走完了一个完整闭环：**定义任务 → 选方向 → 构造数据 → 测基线 → 训练 → 同条件复测 → 导出部署 → 如实呈现结论**。

如果只看"能不能生成文案"，SYSTEM prompt 就够了；微调的价值在"像不像、稳不稳、提示词省不省"。这两者不是替代关系，而是解决不同层面的问题——`before` 实验恰好把这条边界量化了出来。

后面可以继续做的：用 embedding 判分替掉同义词表、加一组 few-shot 对照、换更多超参跑几轮。但最重要的是，每次迭代都能在同一把尺子上量，这才是这个工程真正可复用的部分。
