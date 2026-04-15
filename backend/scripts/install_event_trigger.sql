-- 在每个被管理的数据库中执行此脚本（由平台初始化时自动安装）

CREATE TABLE IF NOT EXISTS _ops_ddl_audit (
    id          BIGSERIAL PRIMARY KEY,
    event_type  TEXT,
    schema_name TEXT,
    object_name TEXT,
    object_type TEXT,
    sql_text    TEXT,
    executed_by TEXT DEFAULT current_user,
    executed_at TIMESTAMPTZ DEFAULT now()
);

CREATE OR REPLACE FUNCTION _ops_capture_ddl()
RETURNS event_trigger LANGUAGE plpgsql AS $$
DECLARE
    obj record;
BEGIN
    FOR obj IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
        INSERT INTO _ops_ddl_audit(event_type, schema_name, object_name, object_type, sql_text)
        VALUES (
            TG_EVENT,
            obj.schema_name,
            obj.object_identity,
            obj.object_type,
            current_query()
        );
    END LOOP;
END;
$$;

DROP EVENT TRIGGER IF EXISTS ops_ddl_audit;
CREATE EVENT TRIGGER ops_ddl_audit
    ON ddl_command_end
    EXECUTE FUNCTION _ops_capture_ddl();
