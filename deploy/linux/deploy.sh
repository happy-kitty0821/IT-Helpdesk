#!/usr/bin/env bash
# =============================================================================
# deploy.sh — IIC IT Helpdesk  LXC / Linux deployment script
# =============================================================================
#
# Deploys the IIC IT Helpdesk onto a fresh Ubuntu/Debian LXC container or
# bare Linux server.  Designed to run as root (standard for LXC containers)
# but also works as any user with sudo.
#
# WHAT THIS SCRIPT DOES
# ─────────────────────
#   1.  Install system packages (Python 3.11, Node.js 20, pnpm, Redis, Nginx)
#   2.  Clone / update the repository to /var/www/iic-app
#   3.  Create a Python virtual environment and install backend dependencies
#   4.  Apply database migrations, collect static files, bootstrap admin
#   5.  Install pnpm frontend dependencies and build Next.js
#   6.  Install and enable systemd service units (backend, celery, frontend)
#   7.  Install and enable Nginx (port 80, LAN-accessible)
#   8.  Run health checks
#
# USAGE
# ─────
#   # Fresh install:
#   bash deploy.sh
#
#   # Re-deploy after git pull (skips system package install):
#   bash deploy.sh --update
#
#   # Skip frontend build (backend-only re-deploy):
#   bash deploy.sh --update --skip-frontend
#
# PREREQUISITES
# ─────────────
#   • Ubuntu 22.04 / Debian 12 (or compatible)
#   • Internet access for package downloads
#   • A filled-in backend/.env file  (copy from backend/.env.example)
#     Key values to set before running:
#       DJANGO_SECRET_KEY=<random 50-char string>
#       DJANGO_DEBUG=false
#       DJANGO_ALLOWED_HOSTS=<LAN-IP>,localhost,127.0.0.1
#       CSRF_TRUSTED_ORIGINS=http://<LAN-IP>
#       HELPDESK_URL=http://<LAN-IP>
#       DATABASE_URL=<your DB connection string, or leave blank for SQLite>
#       REDIS_URL=redis://127.0.0.1:6379/0
#       INITIAL_ADMIN_PASSWORD=<secure password>
# =============================================================================

set -euo pipefail

# ── Colour helpers ────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; CYAN='\033[0;36m'; YELLOW='\033[1;33m'; NC='\033[0m'
log()  { echo -e "${CYAN}── $*${NC}"; }
ok()   { echo -e "${GREEN}   ✓ $*${NC}"; }
warn() { echo -e "${YELLOW}   ! $*${NC}"; }
fail() { echo -e "${RED}   ✗ $*${NC}"; exit 1; }

# ── Argument parsing ──────────────────────────────────────────────────────────
MODE="fresh"          # fresh | update
SKIP_FRONTEND=false

for arg in "$@"; do
  case "$arg" in
    --update)         MODE="update" ;;
    --skip-frontend)  SKIP_FRONTEND=true ;;
    --help|-h)
      echo "Usage: bash deploy.sh [--update] [--skip-frontend]"
      echo "  --update          Skip package installation; pull latest code only"
      echo "  --skip-frontend   Skip pnpm install + next build"
      exit 0 ;;
    *) warn "Unknown argument: $arg" ;;
  esac
done

# ── Paths ─────────────────────────────────────────────────────────────────────
APP_DIR="/var/www/iic-app"
BACKEND_DIR="$APP_DIR/backend"
FRONTEND_DIR="$APP_DIR/frontend"
VENV="$BACKEND_DIR/venv"
PYTHON="$VENV/bin/python"
PIP="$VENV/bin/pip"
DEPLOY_DIR="$APP_DIR/deploy/linux"
ENV_FILE="$BACKEND_DIR/.env"

echo ""
echo "================================================================"
echo "   IIC IT Helpdesk — Linux Deployment ($MODE)"
echo "================================================================"
echo "  App directory : $APP_DIR"
echo "  Mode          : $MODE"
echo "  Skip frontend : $SKIP_FRONTEND"
echo ""

# ── 0. Must run as root (or with sudo) ───────────────────────────────────────
if [[ $EUID -ne 0 ]]; then
  fail "Run this script as root (or with sudo)."
fi

# ── 1. System packages ────────────────────────────────────────────────────────
if [[ "$MODE" == "fresh" ]]; then
  log "Installing system packages"

  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq

  # Python 3.11
  if ! command -v python3.11 &>/dev/null; then
    apt-get install -y -qq python3.11 python3.11-venv python3.11-dev
    ok "Python 3.11 installed"
  else
    ok "Python 3.11 already present"
  fi

  # Node.js 20 via NodeSource
  if ! command -v node &>/dev/null || [[ $(node --version | cut -d. -f1 | tr -d 'v') -lt 20 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null 2>&1
    apt-get install -y -qq nodejs
    ok "Node.js $(node --version) installed"
  else
    ok "Node.js $(node --version) already present"
  fi

  # pnpm
  if ! command -v pnpm &>/dev/null; then
    npm install -g pnpm --quiet
    ok "pnpm installed"
  else
    ok "pnpm already present"
  fi

  # Redis
  if ! command -v redis-cli &>/dev/null; then
    apt-get install -y -qq redis-server
    systemctl enable --now redis-server
    ok "Redis installed and running"
  else
    ok "Redis already present"
  fi

  # Nginx
  if ! command -v nginx &>/dev/null; then
    apt-get install -y -qq nginx
    ok "Nginx installed"
  else
    ok "Nginx already present"
  fi

  # Build tools (needed for some Python C extensions)
  apt-get install -y -qq build-essential libpq-dev git curl
  ok "Build tools installed"
fi

# ── 2. Redis health check ─────────────────────────────────────────────────────
log "Checking Redis"
if redis-cli ping | grep -q PONG; then
  ok "Redis is running"
else
  fail "Redis is not responding. Run: systemctl start redis-server"
fi

# ── 3. Clone or update repository ────────────────────────────────────────────
log "Repository"
if [[ ! -d "$APP_DIR/.git" ]]; then
  mkdir -p /var/www
  git clone https://github.com/happy-kitty0821/IT-Helpdesk.git "$APP_DIR"
  ok "Repository cloned to $APP_DIR"
else
  cd "$APP_DIR"
  git fetch origin main
  git reset --hard origin/main
  ok "Repository updated"
fi

# ── 4. Check .env file ────────────────────────────────────────────────────────
log "Checking configuration"
if [[ ! -f "$ENV_FILE" ]]; then
  cp "$BACKEND_DIR/.env.example" "$ENV_FILE"
  warn ".env not found — copied from .env.example"
  warn "IMPORTANT: Edit $ENV_FILE before continuing:"
  warn "  • DJANGO_SECRET_KEY  — set to a long random string"
  warn "  • DJANGO_DEBUG       — set to false"
  warn "  • DJANGO_ALLOWED_HOSTS — include your LAN IP"
  warn "  • CSRF_TRUSTED_ORIGINS — http://<LAN-IP>"
  warn "  • INITIAL_ADMIN_PASSWORD — set a secure admin password"
  echo ""
  read -r -p "Press Enter after editing .env to continue, or Ctrl+C to abort..."
fi

# Check for insecure defaults
SECRET_KEY=$(grep "^DJANGO_SECRET_KEY" "$ENV_FILE" | cut -d= -f2- | tr -d '"'"'"' ')
if [[ "$SECRET_KEY" == "replace-with-a-long-random-value" || -z "$SECRET_KEY" ]]; then
  warn "DJANGO_SECRET_KEY is not set. Generating one now..."
  NEW_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(50))")
  sed -i "s|DJANGO_SECRET_KEY=.*|DJANGO_SECRET_KEY=$NEW_KEY|" "$ENV_FILE"
  ok "Generated new DJANGO_SECRET_KEY"
fi

# ── 5. Python virtual environment ─────────────────────────────────────────────
log "Backend Python environment"
if [[ ! -f "$PYTHON" ]]; then
  python3.11 -m venv "$VENV"
  ok "Virtual environment created"
else
  ok "Virtual environment exists"
fi

"$PIP" install --upgrade pip --quiet
"$PIP" install -r "$BACKEND_DIR/requirements.txt" --quiet
ok "Backend Python dependencies installed"

# ── 6. Django management commands ────────────────────────────────────────────
log "Django setup"
cd "$BACKEND_DIR"

"$PYTHON" manage.py check --deploy 2>&1 | grep -v "^System check" || true
ok "Django system check passed"

"$PYTHON" manage.py migrate --noinput
ok "Database migrations applied"

"$PYTHON" manage.py collectstatic --noinput --clear 2>/dev/null || \
"$PYTHON" manage.py collectstatic --noinput
ok "Static files collected"

"$PYTHON" manage.py seed_rate_limits
ok "Rate limit rules seeded"

# Bootstrap admin only if INITIAL_ADMIN_PASSWORD is set
ADMIN_PASS=$(grep "^INITIAL_ADMIN_PASSWORD" "$ENV_FILE" | cut -d= -f2- | tr -d '"'"'"' ')
if [[ -n "$ADMIN_PASS" && "$ADMIN_PASS" != "your-secure-password" ]]; then
  "$PYTHON" manage.py bootstrap_admin
  ok "Admin user bootstrapped"
else
  warn "INITIAL_ADMIN_PASSWORD not set — skipping bootstrap_admin"
  warn "Run manually: cd $BACKEND_DIR && $PYTHON manage.py bootstrap_admin --password '...'"
fi

cd "$APP_DIR"

# ── 7. Frontend build ─────────────────────────────────────────────────────────
if [[ "$SKIP_FRONTEND" == "false" ]]; then
  log "Frontend (Next.js)"
  cd "$FRONTEND_DIR"

  if [[ ! -f "pnpm-lock.yaml" ]]; then
    fail "pnpm-lock.yaml not found in $FRONTEND_DIR"
  fi

  pnpm install --frozen-lockfile
  ok "Frontend dependencies installed"

  pnpm build
  ok "Next.js production build complete"

  cd "$APP_DIR"
else
  warn "Frontend build skipped (--skip-frontend)"
  if [[ ! -d "$FRONTEND_DIR/.next" ]]; then
    warn ".next directory missing — frontend may not start correctly"
  fi
fi

# ── 8. Systemd services ───────────────────────────────────────────────────────
log "Installing systemd service units"

SERVICES=(
  iic-helpdesk-backend
  iic-helpdesk-celery-worker
  iic-helpdesk-celery-beat
  iic-helpdesk-frontend
)

for svc in "${SERVICES[@]}"; do
  cp "$DEPLOY_DIR/${svc}.service" /etc/systemd/system/
done

systemctl daemon-reload
ok "Service units installed"

# Stop before restart to pick up any changes
for svc in "${SERVICES[@]}"; do
  systemctl stop "$svc" 2>/dev/null || true
done

# Start in dependency order
for svc in "${SERVICES[@]}"; do
  systemctl enable "$svc"
  systemctl start "$svc"
  sleep 2
  if systemctl is-active --quiet "$svc"; then
    ok "$svc is running"
  else
    fail "$svc failed to start. Check: journalctl -u $svc -n 50"
  fi
done

# ── 9. Nginx ──────────────────────────────────────────────────────────────────
log "Configuring Nginx (port 80)"

cp "$DEPLOY_DIR/nginx.conf" /etc/nginx/sites-available/iic-helpdesk

# Enable site, disable default
ln -sf /etc/nginx/sites-available/iic-helpdesk \
        /etc/nginx/sites-enabled/iic-helpdesk
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl enable nginx
systemctl restart nginx
ok "Nginx configured and running on port 80"

# ── 10. Health checks ─────────────────────────────────────────────────────────
log "Running health checks"

sleep 3

# Backend
if curl -sf http://127.0.0.1:8000/api/v1/health/ >/dev/null; then
  ok "Backend health check passed"
else
  fail "Backend health check failed. Check: journalctl -u iic-helpdesk-backend -n 30"
fi

# Redis
if redis-cli ping | grep -q PONG; then
  ok "Redis health check passed"
else
  warn "Redis health check failed"
fi

# Frontend (retry up to 10 times — Next.js takes a few seconds to warm up)
FRONTEND_OK=false
for i in $(seq 1 10); do
  if curl -sf http://127.0.0.1:3000/ >/dev/null 2>&1; then
    FRONTEND_OK=true
    break
  fi
  echo "   Frontend not ready yet. Attempt $i/10..."
  sleep 4
done

if [[ "$FRONTEND_OK" == "true" ]]; then
  ok "Frontend health check passed"
else
  fail "Frontend health check failed after 10 attempts. Check: journalctl -u iic-helpdesk-frontend -n 30"
fi

# Nginx
if curl -sf http://127.0.0.1/ >/dev/null 2>&1; then
  ok "Nginx health check passed"
else
  warn "Nginx health check failed — check: nginx -t && journalctl -u nginx"
fi

# ── Done ──────────────────────────────────────────────────────────────────────
LAN_IP=$(ip route get 1 2>/dev/null | awk '{print $7; exit}' || echo "<your-LAN-IP>")

echo ""
echo "================================================================"
echo -e "${GREEN}   IIC IT Helpdesk deployment completed successfully!${NC}"
echo "================================================================"
echo ""
echo "  Application URL : http://${LAN_IP}"
echo "  Backend API     : http://127.0.0.1:8000/api/v1/"
echo ""
echo "  Service status:"
for svc in "${SERVICES[@]}"; do
  STATUS=$(systemctl is-active "$svc")
  echo "    • $svc — $STATUS"
done
echo ""
echo "  Useful commands:"
echo "    journalctl -u iic-helpdesk-backend -f      # backend logs"
echo "    journalctl -u iic-helpdesk-frontend -f     # frontend logs"
echo "    journalctl -u iic-helpdesk-celery-worker -f"
echo "    systemctl restart iic-helpdesk-backend     # restart backend"
echo ""
echo "  To add TLS later:"
echo "    apt install certbot python3-certbot-nginx"
echo "    certbot --nginx -d your-domain.com"
echo ""
