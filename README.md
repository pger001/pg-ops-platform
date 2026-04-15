# PG 运维平台 (PostgreSQL Operations Platform)

一个面向多租户的 PostgreSQL 数据库运维管理平台，提供权限快照、批量变更审核、慢查询监控、审计日志和备份管理等核心功能。

## 技术栈

| 层次 | 技术 |
|------|------|
| 后端框架 | FastAPI + Python 3.11 |
| 异步 ORM | SQLAlchemy 2.0 (asyncpg) |
| 数据库迁移 | Alembic |
| 任务队列 | Celery + Redis |
| SQL 分析 | pglast (AST 级别风险分析) |
| 认证 | JWT (python-jose) |
| 前端框架 | React 18 + TypeScript + Vite |
| 状态管理 | Zustand + TanStack Query |
| SQL 编辑器 | Monaco Editor |
| CSS 框架 | Tailwind CSS v3 |
| 元数据库 | PostgreSQL 16 |
| 缓存/队列 | Redis 7 |
| 容器化 | Docker + Docker Compose |

## 快速启动

```bash
# 1. 克隆仓库
git clone <repo-url> pg-ops-platform
cd pg-ops-platform

# 2. 配置环境变量
cp backend/.env.example backend/.env
# 编辑 backend/.env，填入实际数据库凭证

# 3. 启动所有服务
cd deploy
docker compose up -d
```

启动后访问：
- 前端界面：http://localhost:5173
- API 文档：http://localhost:8000/docs
- 默认登录：admin / admin123

## 各模块功能

| 模块 | 路径 | 功能说明 |
|------|------|----------|
| 权限快照 | `/permissions` | 可视化展示各数据库对象的用户权限矩阵，支持历史快照对比 |
| 批量变更 | `/batch` | SQL 变更提交与风险分析，高危 SQL 自动拦截，需审批后执行 |
| 监控面板 | `/monitor` | 实时连接数、慢查询统计，30 秒自动刷新 |
| 审计日志 | `/audit` | 所有 DDL/DML 操作记录，支持按实例、时间范围筛选 |
| 备份管理 | `/backup` | 备份任务记录、PITR 恢复点管理 |

## 风险分析规则

| 风险级别 | 触发条件 |
|----------|----------|
| BLOCK | DROP TABLE/VIEW、TRUNCATE、DELETE（无 WHERE）、DROP COLUMN |
| WARN | CREATE INDEX（不含 CONCURRENTLY）、ALTER COLUMN TYPE（大表） |
| OK | 其他安全 DDL/DML |

## API 文档

- Swagger UI：http://localhost:8000/docs
- ReDoc：http://localhost:8000/redoc

## 开发环境启动

### 前置依赖

- Python 3.11+
- Node.js 20+
- PostgreSQL 14+（本地或远程）
- Redis 7+

### 后端

```bash
cd backend

# 安装依赖（含开发工具）
pip install uv
uv pip install --system -e ".[dev]"

# 配置环境变量
cp .env.example .env
# 编辑 .env 填入数据库连接信息

# 执行数据库迁移
alembic upgrade head

# 启动开发服务器
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# 启动 Celery Worker（新终端）
celery -A app.worker.celery_app worker --loglevel=info

# 启动 Celery Beat（新终端）
celery -A app.worker.celery_app beat --loglevel=info
```

### 前端

```bash
cd frontend

# 安装依赖
npm install

# 启动开发服务器
npm run dev
```

前端默认连接 `http://localhost:8000/api/v1`，可通过 `.env` 中 `VITE_API_BASE_URL` 修改。

### 运行测试

```bash
cd backend

# 运行所有测试并生成覆盖率报告
pytest tests/ -v --cov=app --cov-report=term-missing

# 仅运行单元测试
pytest tests/test_analyzer.py -v

# 仅运行集成测试
pytest tests/test_batch_svc.py -v
```

## 项目结构

```
pg-ops-platform/
├── backend/
│   ├── app/
│   │   ├── api/          # FastAPI 路由（instances, batch, monitor, audit, backup）
│   │   ├── analyzer/     # SQL 风险分析（pglast AST 解析）
│   │   ├── collector/    # 权限/连接/慢查询采集器
│   │   ├── models/       # SQLAlchemy ORM 模型（ops_* 表）
│   │   ├── pgclient/     # asyncpg 连接池管理
│   │   ├── services/     # 业务逻辑层
│   │   └── worker/       # Celery 任务定义
│   ├── alembic/          # 数据库迁移脚本
│   ├── scripts/          # 运维脚本（事件触发器安装等）
│   └── tests/            # 单元测试 + 集成测试
├── frontend/
│   └── src/
│       ├── components/   # 通用组件（Badge, SqlEditor, PrivMatrix 等）
│       └── pages/        # 页面组件
└── deploy/
    └── docker-compose.yml
```
