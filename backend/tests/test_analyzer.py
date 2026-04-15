import pytest
from app.analyzer.sql_analyzer import analyze, is_blocked, RiskLevel


def test_block_drop_table():
    risks = analyze("DROP TABLE orders;")
    assert is_blocked(risks) is True
    assert any(r.level == RiskLevel.BLOCK for r in risks)


def test_block_drop_index():
    risks = analyze("DROP INDEX idx_orders;")
    assert is_blocked(risks) is True


def test_block_truncate():
    risks = analyze("TRUNCATE payments;")
    assert is_blocked(risks) is True
    assert any(r.level == RiskLevel.BLOCK for r in risks)


def test_block_delete_no_where():
    risks = analyze("DELETE FROM orders;")
    assert is_blocked(risks) is True
    assert any(r.level == RiskLevel.BLOCK for r in risks)


def test_delete_with_where_is_ok():
    risks = analyze("DELETE FROM orders WHERE id = 1;")
    assert is_blocked(risks) is False


def test_warn_index_without_concurrent():
    risks = analyze("CREATE INDEX idx ON orders(status);")
    assert is_blocked(risks) is False
    assert any(r.level == RiskLevel.WARN for r in risks)


def test_ok_index_with_concurrent():
    risks = analyze("CREATE INDEX CONCURRENTLY idx ON orders(status);")
    assert is_blocked(risks) is False
    # No block risk
    assert not any(r.level == RiskLevel.BLOCK for r in risks)


def test_ok_safe_alter_add_column():
    risks = analyze("ALTER TABLE orders ADD COLUMN remark TEXT;")
    assert is_blocked(risks) is False
    assert len(risks) == 0


def test_block_drop_column():
    risks = analyze("ALTER TABLE orders DROP COLUMN remark;")
    assert is_blocked(risks) is True


def test_warn_alter_column_type_small_table():
    risks = analyze("ALTER TABLE orders ALTER COLUMN status TYPE VARCHAR(64);")
    assert is_blocked(risks) is False
    assert any(r.level == RiskLevel.WARN for r in risks)


def test_large_table_warn():
    # With CONCURRENTLY on a large table → should warn about long build time (大表)
    sql = "CREATE INDEX CONCURRENTLY idx ON orders(status);"
    sizes = {"orders": 200 * 1024 * 1024}  # 200 MB
    risks = analyze(sql, sizes)
    assert len(risks) > 0, "Expected at least one risk for large table CONCURRENTLY index"
    assert any(r.level == RiskLevel.WARN for r in risks)


def test_large_table_alter_column_warn():
    sql = "ALTER TABLE orders ALTER COLUMN status TYPE VARCHAR(64);"
    sizes = {"orders": 200 * 1024 * 1024}
    risks = analyze(sql, sizes)
    assert any(r.level == RiskLevel.WARN for r in risks)
    assert any("大" in r.message for r in risks)


def test_block_invalid_sql():
    risks = analyze("THIS IS NOT SQL @@##!!")
    assert is_blocked(risks) is True  # parse failure → BLOCK


def test_ok_simple_select():
    risks = analyze("SELECT * FROM orders WHERE id = 1;")
    assert not is_blocked(risks)
    assert len(risks) == 0


def test_ok_insert():
    risks = analyze("INSERT INTO orders (status) VALUES ('pending');")
    assert not is_blocked(risks)
    assert len(risks) == 0
