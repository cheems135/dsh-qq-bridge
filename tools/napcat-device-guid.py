#!/usr/bin/env python3
"""NapCat / NTQQ 设备 GUID 体检与固定。

在运行 NapCat 的那台 Linux / proot / 容器里执行：

    python3 napcat-device-guid.py            # 只读体检
    python3 napcat-device-guid.py --freeze   # 备份并固定 machine-id

GUID 由 NTQQ 按 MD5(/etc/machine-id + MAC) 计算。machine-id 或 MAC 一变，
腾讯侧就是一台新设备，已存登录票据作废、设备管理里多一条记录。

不联网、不改 NapCat 代码，只读本机文件。
"""

from __future__ import annotations

import codecs
import hashlib
import os
import pathlib
import shutil
import struct
import sys
import time

NT_QQ_CANDIDATES = [
    pathlib.Path("/app/.config/QQ/nt_qq"),          # napcat-docker
    pathlib.Path("/root/.config/QQ/nt_qq"),         # proot-distro / root
    pathlib.Path.home() / ".config/QQ/nt_qq",       # 普通用户
    pathlib.Path("/home/napcat/.config/QQ/nt_qq"),
]


def read_machine_id() -> tuple[str, pathlib.Path | None]:
    for p in (pathlib.Path("/etc/machine-id"), pathlib.Path("/var/lib/dbus/machine-id")):
        try:
            value = p.read_text(encoding="utf-8").strip()
        except OSError:
            continue
        if value:
            return value, p
    return "", None


def find_machine_info() -> pathlib.Path | None:
    env = os.environ.get("NAPCAT_NT_QQ")
    if env:
        p = pathlib.Path(env) / "global/nt_data/msf/machine-info"
        if p.exists():
            return p
    for base in NT_QQ_CANDIDATES:
        p = base / "global/nt_data/msf/machine-info"
        if p.exists():
            return p
    return None


def decode_machine_info(raw: bytes) -> str | None:
    """[4 字节大端长度 N][N 字节 ROT13 编码的 MAC 字符串]"""
    if len(raw) < 5:
        return None
    (n,) = struct.unpack(">I", raw[:4])
    if n <= 0 or 4 + n > len(raw):
        return None
    try:
        encoded = raw[4:4 + n].decode("ascii")
    except UnicodeDecodeError:
        return None
    return codecs.encode(encoded, "rot13")


def mac_from_interfaces() -> list[str]:
    """兜底：从网卡读 MAC（proot 里通常就是宿主 wlan0）。"""
    out = []
    net = pathlib.Path("/sys/class/net")
    if net.is_dir():
        for nic in sorted(net.iterdir()):
            try:
                mac = (nic / "address").read_text().strip()
            except OSError:
                continue
            if not mac or mac == "00:00:00:00:00:00":
                continue
            out.append(f"{nic.name}: {mac.lower().replace(':', '-')}")
    return out


def main() -> int:
    freeze = "--freeze" in sys.argv

    print("== /etc/machine-id ==")
    mid, mid_path = read_machine_id()
    print(f"  path : {mid_path or '(未找到)'}")
    print(f"  value: {mid or '(空)'}")

    print("\n== machine-info ==")
    info = find_machine_info()
    mac = None
    if info:
        raw = info.read_bytes()
        mac = decode_machine_info(raw)
        st = info.stat()
        print(f"  path : {info}")
        print(f"  size : {len(raw)} bytes")
        print(f"  mtime: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(st.st_mtime))}")
        print(f"  MAC  : {mac or '(解析失败)'}")
        print(f"  raw  : {raw[:64].hex()}")
    else:
        print("  (未找到：说明这台环境还没成功登录过，或数据目录不在默认位置)")

    print("\n== 网卡 MAC（兜底参考）==")
    for line in mac_from_interfaces() or ["(读不到 /sys/class/net)"]:
        print(f"  {line}")

    print("\n== 当前推算 GUID ==")
    if mid and mac:
        digest = hashlib.md5((mid + mac).encode()).hexdigest()
        print(f"  md5(machine-id + MAC) = {digest}")
        print("  这条就是腾讯眼里的设备标识。截图/记下来，作为固定后的基线。")
    else:
        print("  缺少 machine-id 或 MAC，无法计算。")

    if not freeze:
        print("\n检查完成。要固定 machine-id，加 --freeze 重跑。")
        return 0

    if not mid or not mid_path:
        print("\n没有可固定的 machine-id，退出。", file=sys.stderr)
        return 1

    backup = mid_path.with_suffix(f".bak.{int(time.time())}")
    shutil.copy2(mid_path, backup)
    print(f"\n已备份 {mid_path} -> {backup}")

    # 逐字节重写，确保没有尾随换行差异
    mid_path.write_text(mid + "\n", encoding="utf-8")
    print(f"已固定 {mid_path}，内容不变。")

    if mac:
        print("\n下一步（需手工确认）：")
        print("  1. 确保 NTQQ 数据目录整个被持久化：")
        print("     nt_qq/global/nt_data/msf/machine-info 必须留下来，别被清空")
        print("  2. 容器部署就把 MAC 钉死：")
        print('     docker run --mac-address "02:42:ac:11:00:02" ...')
        print('     compose: mac_address: "02:42:ac:11:00:02"')
        print("  3. 重装 / 重建前，先整目录备份 .config/QQ，重建后原样放回")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
