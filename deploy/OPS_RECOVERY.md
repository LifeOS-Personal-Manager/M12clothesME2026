# 《衣有四时》运维、备份、恢复与回退手册（v2.0+）

## 1. 运行边界与隔离原则

- 仅绑定本机回环地址 `127.0.0.1`，禁止直接暴露公网端口或修改现有美食站端口、反代与数据卷。
- 数据库 `yiyousishi.sqlite3` 与私有图片目录 `media/` 均位于静态目录 `dist/` 之外，所有私有响应带 `Cache-Control: no-store, private`。
- 日志脱敏：启动参数加 `--no-access-log`，不记录明文密码、会话令牌、私人图片内容。

## 2. 端口占用保护

- 启动前通过 `server.app.config.is_port_free("127.0.0.1", port)` 检查端口；若端口已被占用，拒绝启动或通过 `pick_free_port` 切换至空闲端口，绝不终止已有进程。

## 3. 统一备份与校验恢复

```python
from pathlib import Path
from app.backup_ops import create_server_backup, restore_server_backup

# 1. 备份数据库 + 私有图片 + SHA-256 清单
create_server_backup(
    db_path=Path("/data/yiyousishi/yiyousishi.sqlite3"),
    media_dir=Path("/data/yiyousishi/media"),
    backup_dir=Path("/backups/yiyousishi-20261218"),
)

# 2. 恢复前自动在暂存目录核对数据库和全部图片校验值；缺图或篡改直接报错，原实例不动
restore_server_backup(
    backup_dir=Path("/backups/yiyousishi-20261218"),
    target_data_dir=Path("/data/yiyousishi"),
)
```

## 4. 升级回退步骤

1. 升级前先执行统一备份并记录上一版镜像/提交号。
2. 新版在独立临时目录恢复测试备份并校验 `/health`、记录数量与图片 SHA-256。
3. 若出现异常，切回上一版代码与配套数据目录；若已产生新写入，先通过 `/api/v1/me/export` 导出差异后再回退，不直接覆盖。
