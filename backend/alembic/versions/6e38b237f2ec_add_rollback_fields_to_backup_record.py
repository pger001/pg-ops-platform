"""add_rollback_fields_to_backup_record

Revision ID: 6e38b237f2ec
Revises: 3dc2d9f59be2
Create Date: 2026-04-10 11:35:33.024576

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '6e38b237f2ec'
down_revision: Union[str, None] = '3dc2d9f59be2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('ops_backup_record', sa.Column('target_object', sa.String(256), nullable=True))
    op.add_column('ops_backup_record', sa.Column('rollback_sql', sa.Text(), nullable=True))
    op.add_column('ops_backup_record', sa.Column('triggered_by_job_id', sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column('ops_backup_record', 'triggered_by_job_id')
    op.drop_column('ops_backup_record', 'rollback_sql')
    op.drop_column('ops_backup_record', 'target_object')
