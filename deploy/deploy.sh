#!/bin/bash
# ================================================================
# 技术转移工程师题库系统 - 腾讯云一键部署脚本
# 适用系统: Ubuntu 20.04+ / CentOS 7+ / Debian 10+
# ================================================================
set -e

APP_NAME="tech-transfer-quiz"
APP_DIR="/opt/${APP_NAME}"
APP_PORT="${APP_PORT:-3000}"
DOMAIN="${DOMAIN:-}"
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${BLUE}============================================================${NC}"
echo -e "${BLUE}   📋 技术转移工程师题库系统 - 部署脚本${NC}"
echo -e "${BLUE}============================================================${NC}"
echo ""

# ==================== 1. 检查系统 ====================
echo -e "${GREEN}[1/6] 检查系统环境...${NC}"

if command -v apt-get &>/dev/null; then
    PKG_MANAGER="apt"
elif command -v yum &>/dev/null; then
    PKG_MANAGER="yum"
else
    echo -e "${RED}不支持的系统，请使用 Ubuntu/Debian/CentOS${NC}"
    exit 1
fi

# ==================== 2. 安装 Node.js ====================
echo -e "${GREEN}[2/6] 安装 Node.js 18+ ...${NC}"

if command -v node &>/dev/null; then
    NODE_VER=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
    if [ "$NODE_VER" -ge 18 ]; then
        echo "Node.js $(node -v) 已安装，跳过"
    else
        NEED_NODE=1
    fi
else
    NEED_NODE=1
fi

if [ "$NEED_NODE" = "1" ]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo bash -
    if [ "$PKG_MANAGER" = "apt" ]; then
        sudo apt-get install -y nodejs
    else
        sudo yum install -y nodejs
    fi
    echo "Node.js $(node -v) 安装完成"
fi

# ==================== 3. 下载项目 ====================
echo -e "${GREEN}[3/6] 下载项目代码...${NC}"

if [ -d "$APP_DIR" ]; then
    echo "项目目录已存在，更新代码..."
    cd "$APP_DIR"
    git pull origin main
else
    sudo mkdir -p "$APP_DIR"
    sudo chown $USER:$USER "$APP_DIR"
    git clone https://github.com/zhou502186240/tech-transfer-quiz.git "$APP_DIR"
    cd "$APP_DIR"
fi

# ==================== 4. 安装依赖 ====================
echo -e "${GREEN}[4/6] 安装项目依赖...${NC}"
npm install --production

# ==================== 5. 配置 systemd 服务 ====================
echo -e "${GREEN}[5/6] 配置系统服务...${NC}"

SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"

sudo tee "$SERVICE_FILE" > /dev/null << SERVICE_EOF
[Unit]
Description=技术转移工程师题库系统
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$APP_PORT
Environment=JWT_SECRET=$(openssl rand -hex 32)
ExecStart=$(which node) server.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
SERVICE_EOF

sudo systemctl daemon-reload
sudo systemctl enable "$APP_NAME"
sudo systemctl restart "$APP_NAME"

echo "服务已启动"

# ==================== 6. 配置防火墙 ====================
echo -e "${GREEN}[6/6] 配置防火墙...${NC}"

if command -v ufw &>/dev/null; then
    sudo ufw allow $APP_PORT/tcp 2>/dev/null || true
    echo "防火墙已放行端口 $APP_PORT"
elif command -v firewall-cmd &>/dev/null; then
    sudo firewall-cmd --permanent --add-port=$APP_PORT/tcp 2>/dev/null || true
    sudo firewall-cmd --reload 2>/dev/null || true
    echo "防火墙已放行端口 $APP_PORT"
fi

# ==================== 完成 ====================
sleep 2
if systemctl is-active --quiet "$APP_NAME"; then
    echo ""
    echo -e "${GREEN}============================================================${NC}"
    echo -e "${GREEN}  ✅ 部署成功！${NC}"
    echo -e "${GREEN}============================================================${NC}"
    echo ""
    
    SERVER_IP=$(curl -s ifconfig.me 2>/dev/null || echo "YOUR_SERVER_IP")
    echo -e "  🔗 访问地址: ${BLUE}http://${SERVER_IP}:${APP_PORT}${NC}"
    echo ""
    echo "  常用命令:"
    echo "    sudo systemctl status ${APP_NAME}   # 查看状态"
    echo "    sudo systemctl restart ${APP_NAME}  # 重启服务"
    echo "    sudo journalctl -u ${APP_NAME} -f   # 查看日志"
    echo ""
    
    if [ -n "$DOMAIN" ]; then
        echo -e "  ⚠️  要绑定域名 ${DOMAIN}，请参考 deploy/nginx.conf 配置 Nginx"
    else
        echo -e "  💡 要绑定域名 + HTTPS，请参考 deploy/nginx.conf"
    fi
else
    echo -e "${RED}服务启动失败，请检查日志: sudo journalctl -u ${APP_NAME} -n 50${NC}"
    exit 1
fi
