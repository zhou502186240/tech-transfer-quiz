# 技术转移工程师题库系统 - 腾讯云部署指南

## 前置条件

在腾讯云控制台购买一台**轻量应用服务器**（Lighthouse）：

| 推荐配置 | 最低配置 |
|----------|----------|
| CPU: 2核 | CPU: 1核 |
| 内存: 2GB | 内存: 1GB |
| 系统: Ubuntu 22.04 | 系统: Ubuntu 20.04+ |
| 带宽: 3Mbps+ | 带宽: 1Mbps |
| 月费约 ¥50-70 | 月费约 ¥28 |

> 💡 新用户通常有优惠，最低 68元/年

---

## 部署步骤（5分钟）

### 1. 登录服务器

在腾讯云控制台 → 轻量应用服务器 → 点击「登录」，或者用 SSH：

```bash
ssh root@你的服务器IP
```

### 2. 一键部署

```bash
curl -fsSL https://raw.githubusercontent.com/zhou502186240/tech-transfer-quiz/main/deploy/deploy.sh | sudo bash -s -- -
```

脚本自动完成：
- ✅ 安装 Node.js 20
- ✅ 克隆项目代码
- ✅ 安装依赖
- ✅ 配置 systemd 开机自启
- ✅ 配置防火墙

### 3. 访问系统

部署完成后浏览器打开：

```
http://你的服务器IP:3000
```

---

## 绑定域名 + HTTPS（可选）

如果你有自己的域名（如 `exam.yourdomain.com`）：

```bash
# 安装 Nginx
sudo apt install nginx certbot python3-certbot-nginx -y

# 复制配置文件
sudo cp /opt/tech-transfer-quiz/deploy/nginx.conf /etc/nginx/sites-available/tech-transfer-quiz

# 编辑配置，把 YOUR_DOMAIN.com 改成你的域名
sudo nano /etc/nginx/sites-available/tech-transfer-quiz

# 启用站点
sudo ln -s /etc/nginx/sites-available/tech-transfer-quiz /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 获取免费 SSL 证书
sudo certbot --nginx -d 你的域名.com
```

然后在腾讯云 DNS 解析中添加一条 A 记录，指向服务器 IP 即可。

---

## 日常维护

| 操作 | 命令 |
|------|------|
| 查看运行状态 | `sudo systemctl status tech-transfer-quiz` |
| 重启服务 | `sudo systemctl restart tech-transfer-quiz` |
| 查看日志 | `sudo journalctl -u tech-transfer-quiz -f` |
| 更新题库 | `cd /opt/tech-transfer-quiz && git pull && npm install && sudo systemctl restart tech-transfer-quiz` |
| 备份数据 | `cp /opt/tech-transfer-quiz/db/quiz.db ~/backup/quiz-$(date +%Y%m%d).db` |

### 设置自动备份（cron）

```bash
crontab -e
# 添加以下行（每天凌晨2点备份）：
0 2 * * * cp /opt/tech-transfer-quiz/db/quiz.db ~/backup/quiz-$(date +\%Y\%m\%d).db
```
