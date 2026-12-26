# 科普编导 · 自带 API Key 的创作工作台

[本机工作台](http://127.0.0.1:3000) 和腾讯云内测版默认使用 [DeepSeek 官方 API Key](https://platform.deepseek.com/api_keys)，也可以选择 [OpenAI API Key](https://platform.openai.com/api-keys)。DeepSeek 使用 [Responses API](https://api-docs.deepseek.com/zh-cn/guides/responses_api/) 和 `deepseek-v4-pro`，OpenAI 使用 `gpt-5.4-mini`。连接时仅向所选服务查询模型访问权限，不发送稿件。验证成功不代表账户余额充足。创作和检索用量由所选账户承担。没有公共备用密钥，不调用本机 Codex，也不会在失败时改用另一家服务。

输入想法、已有选题、文字、Word、字幕、带文本字幕的视频或公开网页。确认定位、角度和结构后，核查员为关键事实查找依据。确认资料再写稿并独立审稿。逐字稿可查看出处、编辑和导出，确认后进入标题、封面与打包下载。

## 密钥和项目归属

- 原始密钥只在连接时交给工作台后端，云端通过 HTTPS 传输，密钥保存在服务进程内存。浏览器标签页仅暂存会话凭证，刷新可继续使用。闲置一小时、连接满八小时或重启服务后需重新连接。共用电脑请在「API Key 设置」中主动断开。已发出的请求仍可能计费。
- 工作区按服务商与密钥区分。本机与云端各用一套数据库。同一把密钥可以重新打开原有项目，切换密钥会打开另一个工作区。请勿共享密钥。撤销或轮换前先导出需要保留的成果。这里尚未接入独立用户账号。
- 旧项目不会自动归给首次连接者。如需迁移，请在连接页展开「迁移旧版的本机项目」，输入运行目录中 `legacy-workspace.code` 的一次性迁移码。它会将所有未绑定的旧项目归到本次验证成功的密钥。请私下保管迁移码。
- 默认运行目录为 `data/`，可通过 `STUDIO_DIR` 指定。停服后备份整个目录，特别保留 `studio.db` 与 `workspace.secret`，后者用于定位工作区。不要将目录、迁移码或密钥提交至仓库。

## 历史设计参考

- [八个页面与交互说明](design/科普编导-页面设计交接-V2.md)
- [桌面交互原型](design/科普编导-V2-桌面原型.html) 可下载后用浏览器打开。
- [设计预览](design/V2%20设计预览) · [桌面首页](design/科普编导-首页-桌面.png) · [手机首页](design/科普编导-首页-手机.png)

本项目从 [idea-to-launch-kit](https://github.com/hubooooooo/idea-to-launch-kit) 的产品目录独立整理。[工具包许可](TOOLKIT-LICENSE) 随附。历史记录中的 kit.sh 与 verify.sh 属于上游工具包，本仓库可直接运行下方前后端测试。

## 打开工作台

首次启动请先按下方步骤安装依赖并构建前端。可以双击产品目录的「启动科普编导.command」打开工作台。需要重新启动时，在本产品目录运行以下命令，保持终端窗口打开，按 Ctrl+C 停止。

```bash
bash scripts/start.sh
```

网页和后端仅监听本机的 3000 和 8000 端口。每个数据库只运行一个后端进程。云端内测采用下方独立部署配置。

## 腾讯云邀请内测

- 使用现有 HTTPS 站点的 `/science/` 路径。用户填写邀请码和个人密钥。共享邀请码只限制内测范围，不区分用户。与同一域名的其他站点共享浏览器源，扩大开放范围前建议配置独立域名和用户认证。
- 在已装好前端依赖的构建机运行 `bash scripts/tencent/package.sh <公网IP>`。脚本为 x86_64 Linux 与 Python 3.11 打包，在本机 `data/cloud/邀请码.txt` 生成或复用邀请码，发布包中仅含校验值。保持该文件私密。
- 仅限首次部署。在已配置对应 IP 证书、Nginx 及 systemd 的服务器上解包，运行 `bash install.sh <现有HTTPS站点配置文件路径>`。脚本检查默认 443 监听规则、备份原配置并添加路径。保留解包目录里的 `previous-vhost`。更新已有服务时不可直接重复安装。
- 通过 `systemctl status science-video-studio` 检查服务。后端只监听 `127.0.0.1:8317`，运行数据在 `/var/lib/science-video-studio`。停服时备份该目录的数据库和工作区凭据。

## 首次安装或代码更新

要求 Python 3.12、uv、Node.js 24、npm。使用项目内的虚拟环境和锁定依赖。前端改动后重新构建再启动。安装不需要提供 API 密钥。

```bash
cd backend
uv venv --python python3.12
uv pip install -r requirements.txt
cd ../frontend
npm ci
npm run build
cd ..
bash scripts/start.sh
```

## 离线验证

```bash
(cd backend && .venv/bin/python -m pytest -q)
(cd frontend && npm test -- --run && npm run lint && npx tsc --noEmit && npm run build)
```

浏览器回归使用独立的临时数据库和模拟密钥。启动前端后，在另一个终端执行 `backend/.venv/bin/python scripts/qa-server.py`，再在项目目录执行以下命令。浏览器请求会转到 8140 端口的测试服务。

```bash
QA_PORT=3000 node scripts/qa-keys.cjs
QA_PORT=3000 node scripts/qa-ui.cjs
```

真实模型测试可能产生费用。仅在明确授权后使用隔离环境与专用测试密钥。报告问题时不要附带密钥、会话凭证、迁移码或私密稿件。
