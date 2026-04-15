from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from pglast import parse_sql
from pglast import enums as pg_enums
from pglast.visitors import Visitor

LARGE_TABLE_BYTES = 100 * 1024 * 1024  # 100 MB


class RiskLevel(str, Enum):
    BLOCK = "block"
    WARN = "warn"
    OK = "ok"


@dataclass
class RiskItem:
    level: RiskLevel
    message: str
    suggestion: str = ""


class _RiskVisitor(Visitor):
    def __init__(self, table_sizes: dict[str, int] | None = None) -> None:
        self.risks: list[RiskItem] = []
        self.table_sizes: dict[str, int] = table_sizes or {}

    def _table_size(self, rel_node) -> int:
        """Try to extract table name from a RangeVar node and look up its size."""
        try:
            name = rel_node.relname
            return self.table_sizes.get(name, 0)
        except Exception:
            return 0

    # --- DROP ---
    def visit_DropStmt(self, ancestors, node):
        drop_types = {
            pg_enums.ObjectType.OBJECT_TABLE,
            pg_enums.ObjectType.OBJECT_INDEX,
            pg_enums.ObjectType.OBJECT_SCHEMA,
            pg_enums.ObjectType.OBJECT_DATABASE,
            pg_enums.ObjectType.OBJECT_SEQUENCE,
            pg_enums.ObjectType.OBJECT_VIEW,
            pg_enums.ObjectType.OBJECT_MATVIEW,
        }
        obj_type = node.removeType
        if obj_type in drop_types:
            self.risks.append(
                RiskItem(
                    level=RiskLevel.BLOCK,
                    message=f"DROP 语句被拦截（{obj_type.name}），此操作不可逆",
                    suggestion="若需删除，请先备份数据并经过完整审批流程",
                )
            )

    # --- TRUNCATE ---
    def visit_TruncateStmt(self, ancestors, node):
        self.risks.append(
            RiskItem(
                level=RiskLevel.BLOCK,
                message="TRUNCATE 语句被拦截，此操作将清空全表且不可回滚",
                suggestion="若需清空数据，建议分批 DELETE 或先确认有完整备份",
            )
        )

    # --- DELETE 无 WHERE ---
    def visit_DeleteStmt(self, ancestors, node):
        if node.whereClause is None:
            self.risks.append(
                RiskItem(
                    level=RiskLevel.BLOCK,
                    message="DELETE 语句缺少 WHERE 子句，将删除全表数据",
                    suggestion="请添加 WHERE 条件限制删除范围",
                )
            )

    # --- ALTER TABLE ---
    def visit_AlterTableStmt(self, ancestors, node):
        if node.cmds is None:
            return
        for cmd in node.cmds:
            subtype = cmd.subtype
            if subtype == pg_enums.AlterTableType.AT_DropColumn:
                self.risks.append(
                    RiskItem(
                        level=RiskLevel.BLOCK,
                        message="DROP COLUMN 操作被拦截，此操作将永久删除列及其数据",
                        suggestion="若确需删除，请先备份并走审批流程",
                    )
                )
            elif subtype == pg_enums.AlterTableType.AT_AlterColumnType:
                size = self._table_size(node.relation)
                if size > LARGE_TABLE_BYTES:
                    size_mb = size // (1024 * 1024)
                    self.risks.append(
                        RiskItem(
                            level=RiskLevel.WARN,
                            message=f"修改列类型在大表（{size_mb}MB）上会锁表，可能造成服务中断",
                            suggestion="建议在业务低峰期执行，或使用影子表方式迁移",
                        )
                    )
                else:
                    self.risks.append(
                        RiskItem(
                            level=RiskLevel.WARN,
                            message="ALTER COLUMN TYPE 会重写整列数据，可能导致短暂锁表",
                            suggestion="确认表数据量后评估影响，建议在低峰期执行",
                        )
                    )

    # --- CREATE INDEX ---
    def visit_IndexStmt(self, ancestors, node):
        concurrent = getattr(node, "concurrent", False)
        table_name = node.relation.relname if node.relation else ""
        size = self.table_sizes.get(table_name, 0)

        if not concurrent:
            self.risks.append(
                RiskItem(
                    level=RiskLevel.WARN,
                    message="CREATE INDEX 未使用 CONCURRENTLY，会锁表阻塞写操作",
                    suggestion="建议改为 CREATE INDEX CONCURRENTLY 避免锁表",
                )
            )
        else:
            if size > LARGE_TABLE_BYTES:
                size_mb = size // (1024 * 1024)
                self.risks.append(
                    RiskItem(
                        level=RiskLevel.WARN,
                        message=f"在大表（{size_mb}MB）上创建索引耗时较长，期间不可再次 DDL",
                        suggestion="建议在业务低峰期执行，并监控索引构建进度",
                    )
                )


def analyze(sql: str, table_sizes: dict[str, int] | None = None) -> list[RiskItem]:
    """Parse SQL and return a list of RiskItem. Empty list means no risks."""
    try:
        tree = parse_sql(sql)
    except Exception as e:
        return [
            RiskItem(
                level=RiskLevel.BLOCK,
                message=f"SQL 解析失败：{e}",
                suggestion="请检查 SQL 语法",
            )
        ]

    visitor = _RiskVisitor(table_sizes=table_sizes)
    visitor(tree)
    return visitor.risks


def is_blocked(risks: list[RiskItem]) -> bool:
    return any(r.level == RiskLevel.BLOCK for r in risks)
